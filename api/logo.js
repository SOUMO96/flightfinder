import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/logo
export default function handler(req, res) {
  return handle('logo', req, res);
}
