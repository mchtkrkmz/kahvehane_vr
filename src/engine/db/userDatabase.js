// Firebase Auth (Google Sign-In) & Shared Firestore User Registry for Kahvehane VR.
// Strictly enforces: only verified ADMIN_EMAIL (mchtkrkmz@gmail.com) can list members and grant/revoke AI access.

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.js';

export const ADMIN_EMAIL = 'mchtkrkmz@gmail.com';

function sanitizeDisplayName(rawName, email) {
  const fallback = (email || '').split('@')[0] || 'Oyuncu';
  const cleaned = String(rawName || fallback).trim().replace(/\s+/g, ' ');
  return (cleaned || 'Oyuncu').slice(0, 100);
}

function sanitizeAvatarId(rawAvatarId) {
  const cleaned = String(rawAvatarId || 'dayi')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  if (cleaned.length >= 1 && cleaned.length <= 40) return cleaned;
  return 'dayi';
}

function sanitizePhotoUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 2048) return '';
  if (str.startsWith('https://') || str.startsWith('http://')) return str;
  return '';
}

function toIsoStringSafe(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') {
    try {
      return ts.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (typeof ts === 'string') return ts;
  if (ts instanceof Date) return ts.toISOString();
  return null;
}

export function getStandaloneAuthUrl() {
  if (typeof window === 'undefined' || !window.location) return '';
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
  }
  return standaloneUrl.toString();
}

export function mapAuthError(err) {
  const code = err?.code || '';
  let message = err?.message || 'Google ile giriş başarısız oldu.';
  let showOpenInBrowser = false;

  if (code === 'auth/popup-blocked') {
    message = 'Tarayıcı açılır pencereyi (popup) engelledi. Lütfen popup izni verin veya harici tarayıcıda açın.';
    showOpenInBrowser = true;
  } else if (code === 'auth/popup-closed-by-user') {
    message = 'Giriş penceresi tamamlanmadan kapatıldı. Tekrar deneyin.';
    showOpenInBrowser = true;
  } else if (code === 'auth/cancelled-popup-request') {
    message = 'Önceki giriş isteği iptal edildi. Lütfen tekrar deneyin.';
    showOpenInBrowser = true;
  } else if (code === 'auth/unauthorized-domain') {
    message =
      'Bu alan adı Firebase Auth için henüz yetkilendirilmemiş veya yayılma sürecinde (yaklaşık 60 sn). Sayfayı yenileyip tekrar deneyin.';
    showOpenInBrowser = true;
  } else if (code === 'auth/network-request-failed') {
    message = 'Ağ bağlantısı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.';
  } else if (code === 'auth/account-exists-with-different-credential') {
    message = 'Bu e-posta adresi farklı bir giriş yöntemiyle ilişkili.';
  }

  const out = new Error(message);
  out.code = code;
  out.showOpenInBrowser = showOpenInBrowser;
  return out;
}

function formatUserDoc(data, fallbackUid, authUser = null) {
  const email = String(data?.email || authUser?.email || '').trim().toLowerCase();
  const emailVerified = authUser ? authUser.emailVerified === true : true;
  const isAdmin = email === ADMIN_EMAIL && emailVerified;
  return {
    uid: data?.uid || fallbackUid,
    name: data?.name || sanitizeDisplayName(authUser?.displayName, email),
    email,
    emailVerified,
    avatarId: sanitizeAvatarId(data?.avatarId || 'dayi'),
    photoURL: sanitizePhotoUrl(data?.photoURL || authUser?.photoURL || ''),
    role: isAdmin ? 'ADMIN' : data?.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
    isAdmin,
    aiAccess: isAdmin ? true : Boolean(data?.aiAccess),
    createdAt: toIsoStringSafe(data?.createdAt),
    lastSeenAt: toIsoStringSafe(data?.lastSeenAt),
    updatedAt: toIsoStringSafe(data?.updatedAt),
  };
}

export class UserDatabaseEngine {
  constructor() {
    this._currentUser = null;
    this._authUnsub = null;
    this._userDocUnsub = null;
    this._ensureInFlight = new Map();
    this._preferredAvatarId = 'dayi';
  }

  _isVerifiedAdminAuthUser(fbUser) {
    return Boolean(
      fbUser &&
        typeof fbUser.email === 'string' &&
        fbUser.email.trim().toLowerCase() === ADMIN_EMAIL &&
        fbUser.emailVerified === true
    );
  }

  getActiveSession() {
    return this._currentUser;
  }

  async _ensureUserProfile(fbUser, preferredAvatarId = null) {
    if (!fbUser?.uid) return null;
    const email = String(fbUser.email || '').trim().toLowerCase();
    if (!email || fbUser.emailVerified !== true) {
      throw new Error('Google hesabınızın e-posta adresi doğrulanmış olmalıdır.');
    }

    if (this._ensureInFlight.has(fbUser.uid)) {
      return this._ensureInFlight.get(fbUser.uid);
    }

    const work = (async () => {
      const userPath = `users/${fbUser.uid}`;
      const userRef = doc(db, 'users', fbUser.uid);
      const safeName = sanitizeDisplayName(fbUser.displayName, email);
      const safePhoto = sanitizePhotoUrl(fbUser.photoURL);
      const safeAvatar = sanitizeAvatarId(preferredAvatarId || this._preferredAvatarId || 'dayi');
      const isAdmin = email === ADMIN_EMAIL && fbUser.emailVerified === true;

      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, userPath);
      }

      if (!snap.exists()) {
        const payload = {
          uid: fbUser.uid,
          name: safeName,
          email,
          avatarId: safeAvatar,
          photoURL: safePhoto,
          role: isAdmin ? 'ADMIN' : 'PLAYER',
          aiAccess: isAdmin,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        try {
          await setDoc(userRef, payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, userPath);
        }
      } else {
        const existing = snap.data() || {};
        const patch = {
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safeName && safeName !== existing.name) {
          patch.name = safeName;
        }
        if (safePhoto !== (existing.photoURL || '')) {
          patch.photoURL = safePhoto;
        }
        try {
          await updateDoc(userRef, patch);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, userPath);
        }
      }

      let freshSnap;
      try {
        freshSnap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, userPath);
      }

      return freshSnap?.exists() ? formatUserDoc(freshSnap.data(), fbUser.uid, fbUser) : null;
    })();

    this._ensureInFlight.set(fbUser.uid, work);
    try {
      return await work;
    } finally {
      this._ensureInFlight.delete(fbUser.uid);
    }
  }

  /**
   * Subscribes to Firebase Auth state changes and keeps the active member's
   * own Firestore profile synchronized in real time (so admin AI toggles take effect live).
   */
  subscribeAuth(onUserChange) {
    this._authUnsub?.();
    this._userDocUnsub?.();
    this._userDocUnsub = null;

    this._authUnsub = onAuthStateChanged(auth, async (fbUser) => {
      this._userDocUnsub?.();
      this._userDocUnsub = null;

      if (!fbUser) {
        this._currentUser = null;
        onUserChange?.(null);
        return;
      }

      try {
        const profile = await this._ensureUserProfile(fbUser);
        if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) return;
        this._currentUser = profile;
        onUserChange?.(profile);
      } catch (err) {
        console.error('Auth profile sync failed:', err);
        this._currentUser = null;
        onUserChange?.(null, err);
        return;
      }

      const userPath = `users/${fbUser.uid}`;
      this._userDocUnsub = onSnapshot(
        doc(db, 'users', fbUser.uid),
        (docSnap) => {
          if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) return;
          if (!docSnap.exists()) return;
          const updated = formatUserDoc(docSnap.data(), fbUser.uid, auth.currentUser);
          this._currentUser = updated;
          onUserChange?.(updated);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, userPath);
          } catch (formatted) {
            console.error(formatted);
          }
        }
      );
    });

    return () => {
      this._authUnsub?.();
      this._authUnsub = null;
      this._userDocUnsub?.();
      this._userDocUnsub = null;
    };
  }

  async signInWithGoogle(preferredAvatarId = 'dayi') {
    this._preferredAvatarId = sanitizeAvatarId(preferredAvatarId);

    if (typeof window !== 'undefined' && window.location) {
      const standaloneUrl = new URL(window.location.href);
      if (standaloneUrl.hostname === '127.0.0.1') {
        standaloneUrl.hostname = 'localhost';
        window.location.replace(standaloneUrl.toString());
        return null;
      }
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    let cred;
    try {
      cred = await signInWithPopup(auth, provider);
    } catch (err) {
      throw mapAuthError(err);
    }

    const profile = await this._ensureUserProfile(cred.user, this._preferredAvatarId);
    this._currentUser = profile;
    return profile;
  }

  async signOutUser() {
    this._userDocUnsub?.();
    this._userDocUnsub = null;
    this._currentUser = null;
    await signOut(auth);
  }

  async clearSession() {
    await this.signOutUser();
  }

  // Admin Only: fetch all registered members from shared Firestore DB
  async listAllUsersForAdmin() {
    if (!this._isVerifiedAdminAuthUser(auth.currentUser)) {
      throw new Error('Bu işlem için yalnızca doğrulanmış yönetici hesabı yetkilidir.');
    }
    const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
    let snap;
    try {
      snap = await getDocs(q);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
    return snap.docs.map((d) => formatUserDoc(d.data(), d.id, null));
  }

  // Admin Only: live subscription to all registered members across all devices
  subscribeAllUsersForAdmin(onUsers, onError) {
    if (!this._isVerifiedAdminAuthUser(auth.currentUser)) {
      onError?.(new Error('Bu işlem için yalnızca doğrulanmış yönetici hesabı yetkilidir.'));
      return () => {};
    }
    const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => formatUserDoc(d.data(), d.id, null));
        onUsers?.(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'users');
        } catch (formatted) {
          onError?.(formatted);
        }
      }
    );
  }

  // Admin Only: grant or revoke AI access for a member document by UID
  async setUserAiAccess(targetUid, enabled) {
    if (!this._isVerifiedAdminAuthUser(auth.currentUser)) {
      throw new Error('Bu işlem için yalnızca doğrulanmış yönetici hesabı yetkilidir.');
    }
    const uid = String(targetUid || '').trim();
    if (!uid) {
      throw new Error('Üye kimliği (UID) bulunamadı.');
    }
    const userPath = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        aiAccess: Boolean(enabled),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
    return { uid, aiAccess: Boolean(enabled) };
  }
}

export const userDb = new UserDatabaseEngine();
