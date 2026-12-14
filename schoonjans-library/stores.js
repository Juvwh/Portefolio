// Stockage des livres : soit dans le navigateur (mode local), soit dans Firebase (synchronisé).
// Les deux exposent la même interface : subscribe, add, update, remove, addMany.

const FIELDS = ['title', 'series', 'tome', 'authors', 'copies', 'note', 'isbn', 'cover'];

/** Ne garde que les champs connus, nettoyés. */
export function cleanBook(b) {
  const out = {};
  for (const k of FIELDS) {
    if (!(k in b)) continue;
    if (k === 'copies') out.copies = Math.max(1, parseInt(b.copies, 10) || 1);
    else out[k] = String(b[k] ?? '').trim();
  }
  return out;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------------------------------------------------------------- mode local
export function createLocalStore() {
  const KEY = 'bibliotheque.livres.v1';
  const listeners = new Set();
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  };
  const emit = () => { const list = read(); listeners.forEach((cb) => cb(list, { fromCache: false })); };
  const write = (list) => { localStorage.setItem(KEY, JSON.stringify(list)); emit(); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) emit(); });

  return {
    kind: 'local',
    subscribe(cb) {
      listeners.add(cb);
      cb(read(), { fromCache: false });
      return () => listeners.delete(cb);
    },
    /** Renvoie tout de suite l'identifiant du nouveau livre ; saved se résout une fois enregistré. */
    add(book) {
      const list = read();
      const b = { copies: 1, ...cleanBook(book), id: newId(), createdAt: Date.now() };
      list.push(b);
      write(list);
      return { id: b.id, saved: Promise.resolve() };
    },
    async update(id, patch) {
      write(read().map((b) => (b.id === id ? { ...b, ...cleanBook(patch), updatedAt: Date.now() } : b)));
    },
    async remove(id) {
      write(read().filter((b) => b.id !== id));
    },
    async addMany(books) {
      const list = read();
      const now = Date.now();
      for (const book of books) list.push({ copies: 1, ...cleanBook(book), id: newId(), createdAt: now });
      write(list);
    },
  };
}

// ---------------------------------------------------------------- Firebase
const FB_VERSION = '13.5.0';
const FB_BASE = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;

export async function initFirebase(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB_BASE + 'firebase-app.js'),
    import(FB_BASE + 'firebase-auth.js'),
    import(FB_BASE + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  A.getRedirectResult(auth).catch(() => {});

  let db;
  try {
    // Cache hors-ligne : la liste reste consultable en librairie même sans réseau.
    db = F.initializeFirestore(app, {
      localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    });
  } catch {
    db = F.getFirestore(app);
  }

  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  return {
    onUser: (cb) => A.onAuthStateChanged(auth, cb),
    async signIn() {
      try {
        await A.signInWithPopup(auth, provider);
      } catch (e) {
        if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/operation-not-supported-in-this-environment') {
          await A.signInWithRedirect(auth, provider);
        } else {
          throw e;
        }
      }
    },
    signOut: () => A.signOut(auth),

    /**
     * Ce compte peut-il modifier la liste ? Oui s'il existe un document editeurs/<son adresse>
     * (créé à la main dans la console Firebase, voir CONFIGURATION.md).
     */
    async isEditor(user) {
      if (!user?.email) return false;
      try {
        return (await F.getDoc(F.doc(db, 'editeurs', user.email))).exists();
      } catch {
        return false;
      }
    },

    // Une seule bibliothèque, lisible par tous ; les règles Firestore réservent l'écriture aux éditeurs.
    store: (() => {
      const col = F.collection(db, 'livres');
      return {
        kind: 'firebase',
        subscribe(cb, onError) {
          return F.onSnapshot(
            col,
            { includeMetadataChanges: true },
            (snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id })), { fromCache: snap.metadata.fromCache }),
            onError,
          );
        },
        add(book) {
          const ref = F.doc(col);
          const saved = F.setDoc(ref, { copies: 1, ...cleanBook(book), createdAt: F.serverTimestamp() });
          return { id: ref.id, saved };
        },
        update: (id, patch) => F.updateDoc(F.doc(col, id), { ...cleanBook(patch), updatedAt: F.serverTimestamp() }),
        remove: (id) => F.deleteDoc(F.doc(col, id)),
        async addMany(books) {
          for (let i = 0; i < books.length; i += 400) {
            const batch = F.writeBatch(db);
            for (const book of books.slice(i, i + 400)) {
              batch.set(F.doc(col), { copies: 1, ...cleanBook(book), createdAt: F.serverTimestamp() });
            }
            await batch.commit();
          }
        },
      };
    })(),
  };
}
