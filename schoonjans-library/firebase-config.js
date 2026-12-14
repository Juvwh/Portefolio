// Configuration Firebase de « Ma bibliothèque ».
//
// Tant que la valeur ci-dessous est `null`, la page fonctionne en « mode local » :
// les livres sont enregistrés uniquement dans le navigateur utilisé.
//
// Pour synchroniser ton téléphone et ton PC, suis schoonjans-library/CONFIGURATION.md puis
// remplace `null` par l'objet `firebaseConfig` que la console Firebase te donne, par exemple :
//
// export const firebaseConfig = {
//   apiKey: "AIza…",
//   authDomain: "ma-bibliotheque-xxxx.firebaseapp.com",
//   projectId: "ma-bibliotheque-xxxx",
//   storageBucket: "ma-bibliotheque-xxxx.firebasestorage.app",
//   messagingSenderId: "…",
//   appId: "1:…:web:…"
// };
//
// Ces valeurs ne sont pas secrètes : la protection vient des règles Firestore
// (tout le monde peut lire la liste ; seuls les comptes Google inscrits comme éditeurs la modifient).

export const firebaseConfig = {
  apiKey: "AIzaSyBd2IjiLHOxUwu0DSJGKIumlZ1j8pEvjt8",
  authDomain: "schoonjans-library.firebaseapp.com",
  projectId: "schoonjans-library",
  storageBucket: "schoonjans-library.firebasestorage.app",
  messagingSenderId: "645009106592",
  appId: "1:645009106592:web:9315affe5f7bc50aa10bc5"
};

