import { Router } from 'express';
import { assertId, httpError } from '../lib/http.js';
import { MediaFile, saveMedia } from '../models/MediaFile.js';
import { serveOrderMedia } from '../lib/orderAttachments.js';

// Reference photos, voice instructions and payment proofs, for signed-in staff only.
const router = Router();

router.get('/:id', async (req, res) => {
  const file = await MediaFile.findById(assertId(req.params.id, 'file')).select('+data');
  if (!file) throw httpError(404, 'That file was not found.');
  serveOrderMedia(req, res, file);
});

router.post('/', async (req, res) => {
  const { base64, mimeType, fileName } = req.body || {};
  const file = await saveMedia({ base64, mimeType, fileName, from: 'staff', createdBy: req.user._id });
  res.status(201).json({ file: { _id: file._id, kind: file.kind, mimeType: file.mimeType, fileName: file.fileName } });
});

export default router;
