import Joi from 'joi';
import { ApiError } from '../middleware/errorHandler.js';
import { collectUserData, deleteUserData } from '../services/account/accountData.service.js';

export const DELETE_CONFIRM_TEXT = 'DELETE MY ACCOUNT';

// Exactly { confirm: "DELETE MY ACCOUNT" }. Any other field (a `uid`, say) is a 400.
const deleteSchema = Joi.object({
  confirm: Joi.string().valid(DELETE_CONFIRM_TEXT).required(),
}).unknown(false).required();

function exportFilename(date = new Date()) {
  return `postl-data-${date.toISOString().slice(0, 10)}.json`;
}

// Both handlers use only req.user.uid, set by authenticate from the verified ID token.

export async function exportAccountData(req, res) {
  const data = await collectUserData(req.user.uid);
  res.set('Cache-Control', 'no-store');
  res.set('Content-Disposition', `attachment; filename="${exportFilename()}"`);
  // The file itself is the export document (not wrapped in { data, error }), so it opens as-is.
  res.type('application/json').send(JSON.stringify(data, null, 2));
}

export async function deleteAccount(req, res) {
  const { error } = deleteSchema.validate(req.body, { convert: false });
  if (error) {
    throw new ApiError('confirmation_required', `To delete your account, send { "confirm": "${DELETE_CONFIRM_TEXT}" } and nothing else.`, 400, false);
  }
  const result = await deleteUserData(req.user.uid);
  res.set('Cache-Control', 'no-store');
  res.json({ data: result, error: null });
}
