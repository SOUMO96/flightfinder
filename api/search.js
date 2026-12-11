import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/search
export default function handler(req, res) {
  return handle('search', req, res);
}
