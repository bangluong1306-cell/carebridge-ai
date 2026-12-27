/* CareBridge AI – Real-time Database Layer (Firebase Firestore + localStorage fallback) */
(function (global) {
  "use strict";

  const FIREBASE_CONFIG_KEY = "carebridge_firebase_config_v1";
  const COLLECTION_NAME = "carebridge_cases";

  const DEFAULT_FIREBASE_CONFIG = {
    apiKey: "AIzaSyBCKbVzfb7i5nwa9SpCYGjVUe7FHbX3Qdg",
    authDomain: "carebridge-ai-cf98a.firebaseapp.com",
    projectId: "carebridge-ai-cf98a",
    storageBucket: "carebridge-ai-cf98a.firebasestorage.app",
    messagingSenderId: "854716462710",
    appId: "1:854716462710:web:9d9112acaf6fe2cc7e1157"
  };

  let firestoreDb = null;
  let unsubscribeListener = null;
  let isCloudActive = false;

  function getFirebaseConfig() {
    try {
      const raw = global.localStorage.getItem(FIREBASE_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.apiKey && parsed.projectId) {
          return parsed;
        }
      }
    } catch (_err) {
      // Fall back to default
    }
    return DEFAULT_FIREBASE_CONFIG;
  }

  function setFirebaseConfig(configObj) {
    try {
      if (configObj && configObj.apiKey && configObj.projectId) {
        global.localStorage.setItem(FIREBASE_CONFIG_KEY, JSON.stringify(configObj));
      } else {
        global.localStorage.removeItem(FIREBASE_CONFIG_KEY);
      }
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function initCloud(onCasesUpdate, onStatusChange) {
    const config = getFirebaseConfig();
    if (!config || !global.firebase || typeof global.firebase.initializeApp !== "function") {
      isCloudActive = false;
      if (typeof onStatusChange === "function") onStatusChange(false);
      return false;
    }

    try {
      if (!global.firebase.apps || !global.firebase.apps.length) {
        global.firebase.initializeApp(config);
      }
      firestoreDb = global.firebase.firestore();
      isCloudActive = true;
      if (typeof onStatusChange === "function") onStatusChange(true);

      if (unsubscribeListener) {
        unsubscribeListener();
      }

      unsubscribeListener = firestoreDb
        .collection(COLLECTION_NAME)
        .onSnapshot(
          (snapshot) => {
            const activeCases = [];
            const historyCases = [];
            snapshot.forEach((doc) => {
              const data = doc.data();
              if (!data) return;
              if (data.status === "COMPLETED") {
                historyCases.push(data);
              } else {
                activeCases.push(data);
              }
            });
            if (typeof onCasesUpdate === "function") {
              onCasesUpdate(activeCases, historyCases);
            }
          },
          (_err) => {
            isCloudActive = false;
            if (typeof onStatusChange === "function") onStatusChange(false);
          }
        );

      return true;
    } catch (_err) {
      isCloudActive = false;
      if (typeof onStatusChange === "function") onStatusChange(false);
      return false;
    }
  }

  async function upsertCase(record) {
    if (!isCloudActive || !firestoreDb || !record || !record.id) return false;
    try {
      await firestoreDb.collection(COLLECTION_NAME).doc(record.id).set(record);
      return true;
    } catch (_err) {
      return false;
    }
  }

  async function deleteCase(caseId) {
    if (!isCloudActive || !firestoreDb || !caseId) return false;
    try {
      await firestoreDb.collection(COLLECTION_NAME).doc(caseId).delete();
      return true;
    } catch (_err) {
      return false;
    }
  }

  async function syncAllCases(activeCases, historyCases) {
    if (!isCloudActive || !firestoreDb) return false;
    try {
      const batch = firestoreDb.batch();
      const all = [...(activeCases || []), ...(historyCases || [])];
      all.forEach((item) => {
        if (item && item.id) {
          const ref = firestoreDb.collection(COLLECTION_NAME).doc(item.id);
          batch.set(ref, item);
        }
      });
      await batch.commit();
      return true;
    } catch (_err) {
      return false;
    }
  }

  global.CareBridgeDB = {
    getFirebaseConfig,
    setFirebaseConfig,
    initCloud,
    upsertCase,
    deleteCase,
    syncAllCases,
    isCloud: () => isCloudActive
  };
})(window);
