import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCm1n6L8BspPCAl3zgC-TAw4Nxtedk96AY",
  authDomain: "musicpalyer-2af9f.firebaseapp.com",
  projectId: "musicpalyer-2af9f",
  storageBucket: "musicpalyer-2af9f.firebasestorage.app",
  messagingSenderId: "1076356897224",
  appId: "1:1076356897224:web:638d285651cbbd0095c8fd",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
