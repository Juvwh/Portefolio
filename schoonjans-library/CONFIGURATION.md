# Ma bibliothèque : configurer Firebase

Sans configuration, la page `/schoonjans-library/` fonctionne en **mode local** : les livres restent dans le
navigateur utilisé, et personne d'autre ne les voit.

Avec Firebase (gratuit, plan « Spark ») :
- **tout le monde** peut consulter la bibliothèque sur <https://justinvanwichelen.be/schoonjans-library/>, sans compte ;
- seuls les **éditeurs** (toi et les proches que tu choisis) peuvent ajouter et modifier des livres,
  après s'être connectés avec leur compte Google (menu › **Se connecter pour modifier**).

Les notes perso des livres sont donc visibles par tous. Compte environ 15 minutes.

## 1. Créer le projet

1. Va sur <https://console.firebase.google.com> et connecte-toi avec ton compte Google.
2. **Créer un projet**, nomme-le par exemple `ma-bibliotheque`. Google Analytics n'est pas utile : désactive-le.

## 2. Activer la connexion Google (pour les éditeurs)

1. Menu de gauche : **Authentication** > **Commencer**.
2. Onglet **Méthode de connexion** > **Google** > **Activer**, choisis ton adresse comme e-mail d'assistance, puis **Enregistrer**.
3. Onglet **Paramètres** > **Domaines autorisés** > **Ajouter un domaine** : `justinvanwichelen.be`
   (`localhost` y est déjà, pour tester sur ton PC).

## 3. Créer la base de données

1. Menu de gauche : **Firestore** (rubrique « Databases & Storage » ou « Build » selon l'interface)
   > **Créer une base de données**.
2. Si on te demande l'édition : **Standard**. Laisse l'identifiant de la base vide ou sur `(default)` :
   la page utilise la base par défaut.
3. Emplacement : `europe-west1 (Belgique)`. Démarre en **mode production**.
4. Onglet **Règles** : remplace tout par le texte ci-dessous, puis **Publier**.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Un éditeur = un compte Google dont l'adresse a un document dans « editeurs ».
    function estEditeur() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && exists(/databases/$(database)/documents/editeurs/$(request.auth.token.email));
    }
    // Les livres : tout le monde lit, seuls les éditeurs modifient.
    match /livres/{livre} {
      allow read: if true;
      allow write: if estEditeur();
    }
    // Chacun peut seulement vérifier s'il est lui-même éditeur (la liste des adresses reste privée).
    match /editeurs/{email} {
      allow read: if request.auth != null && request.auth.token.email == email;
    }
  }
}
```

## 4. Choisir les éditeurs

Toujours dans **Firestore**, onglet **Données** :

1. **Commencer une collection**. ID de la collection : `editeurs`.
2. ID du document : ton adresse Gmail, **exactement** comme Google l'écrit, en minuscules
   (par exemple `prenom.nom@gmail.com`).
3. Ajoute un champ, par exemple `nom` (type string) = `Justin`, puis **Enregistrer**.

Pour chaque proche qui doit pouvoir modifier : dans la collection `editeurs`, **Ajouter un document**
avec son adresse Gmail comme ID (même méthode). Pour retirer quelqu'un : supprime son document.
Ces adresses ne sont visibles que dans la console Firebase, jamais sur la page.

## 5. Relier la page à Firebase

1. Roue dentée > **Paramètres du projet** > onglet **Général** > **Vos applications** > icône Web `</>`.
2. Nom : `bibliotheque`. Pas besoin de Firebase Hosting.
3. Firebase affiche un objet `firebaseConfig = { apiKey: …, authDomain: …, … }`.
   Copie-le dans `schoonjans-library/firebase-config.js` à la place de `null`.
   Ces valeurs ne sont pas secrètes : ce sont les règles de l'étape 3 qui protègent la liste.

## 6. Importer ta liste

1. À la racine du dépôt, lance `python -m http.server 8765` et ouvre <http://localhost:8765/schoonjans-library/>.
2. Menu (les deux traits en haut à droite) › **Se connecter pour modifier**, avec un compte éditeur.
3. Menu › **Importer ma liste de départ (286 livres)**. Les couvertures sont incluses.
   Si tu as modifié des livres en mode local, fais d'abord menu › **Exporter une sauvegarde** dans ce
   navigateur-là et importe plutôt ce fichier (menu › **Importer un fichier**).

## 7. Mettre en ligne

1. Commit et push comme d'habitude. Le fichier `schoonjans-library/bibliotheque-initiale.json` (ta liste de départ)
   est dans `.gitignore` : il ne sera pas publié.
   Les images de `schoonjans-library/couvertures/` doivent, elles, être publiées avec la page : Firebase ne garde
   que la liste (le texte), et chaque livre pointe vers son image sur ton site. Elles seront donc
   visibles par tous sur ton site et sur GitHub.
2. Partage l'adresse <https://justinvanwichelen.be/schoonjans-library/> : les visiteurs voient l'étagère, la
   recherche, la liste et les doublons, sans boutons de modification.
3. Sur ton téléphone : ouvre la même adresse, connecte-toi pour pouvoir ajouter des livres.
   Tu peux l'ajouter à l'écran d'accueil (Partager > Sur l'écran d'accueil).

Pour voir la page comme un visiteur, ajoute `?visiteur` à l'adresse :
<https://justinvanwichelen.be/schoonjans-library/?visiteur>.

La liste reste consultable sans réseau (en librairie, par exemple) une fois chargée une première fois.
Le plan gratuit permet environ 170 ouvertures de la page par jour pour 286 livres (50 000 lectures par
jour), ce qui suffit largement pour un usage entre proches.

## 8. (Optionnel) Couvertures automatiques via Google Books

Quand tu scannes un code-barres, la page cherche la couverture du livre en ligne : d'abord sur Google Books,
puis sur Open Library. Sans réglage, Google Books refuse souvent de répondre (son quota gratuit sans clé est
partagé par tout le monde et souvent épuisé) : seule Open Library est alors utilisée, et elle connaît peu
de BD françaises. Pour activer Google Books avec la clé de ton projet :

1. Ouvre <https://console.cloud.google.com/apis/library/books.googleapis.com>, choisis le projet
   `schoonjans-library` et clique sur **Activer**.
2. Ouvre <https://console.cloud.google.com/apis/credentials>, clique sur
   **Browser key (auto created by Firebase)**.
3. Dans **API restrictions**, garde « Restrict key », ajoute **Books API** à la liste, puis **Enregistrer**.
   Ne retire pas les API déjà cochées (Authentication, Firestore) et n'ajoute jamais « Generative Language API ».

C'est gratuit (environ 1 000 recherches par jour). Rien à changer dans la page : elle utilise déjà la clé de
`firebase-config.js`, et revient à Open Library si Google Books ne répond pas.

Quand aucune source n'a la couverture, le formulaire propose **Photo** : prends l'album en photo avec le
téléphone. L'image est réduite (environ 30 Ko) et enregistrée avec le livre dans Firebase.
