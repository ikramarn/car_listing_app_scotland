/**
 * Auth_Service public exports.
 * The server entry point is server.ts; this file re-exports the Express app
 * so integration tests can import it without starting a real HTTP listener.
 */
export { app } from './app';
