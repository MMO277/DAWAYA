/**
 * On-demand Firebase Storage loader (upload/delete intent only).
 * Delegates to firebaseClient so storage shares the lazily-created app and
 * never rides along with the anonymous shell.
 */
export { loadFirebaseStorage } from './firebaseClient';
