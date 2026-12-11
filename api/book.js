import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/book
export default function handler(req, res) {
  return handle('book', req, res);
}
