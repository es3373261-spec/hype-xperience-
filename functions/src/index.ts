import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  calculateCommissionSplit,
  executeIdempotentBookingPayment,
  PaymentChannel,
} from './walletTransactions';
import { calculateTaxiFare, TransportTier } from './pricing';

if (admin.apps.length === 0) {
  admin.initializeApp();
}

export { calculateCommissionSplit, executeIdempotentBookingPayment };
export { chatWithAura } from './aura';
export { createWalletRechargeIntent, stripeWebhook } from './wallet';
export { readTripChatForSupport } from './support';

/**
 * Callable transaccional para procesar pagos de reservas con idempotencia desde el cliente.
 */
export const processBookingPayment = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión para pagar una reserva.');
  }

  const data = request.data as {
    idempotencyKey?: string;
    providerUserId?: string;
    bookingId?: string;
    amountMXN?: number;
    channel?: PaymentChannel;
  };

  if (!data?.idempotencyKey || !data?.providerUserId || !data?.bookingId || typeof data?.amountMXN !== 'number') {
    throw new HttpsError('invalid-argument', 'Faltan parámetros requeridos para procesar el pago.');
  }

  try {
    return await executeIdempotentBookingPayment(admin.firestore(), {
      idempotencyKey: data.idempotencyKey,
      touristId: request.auth.uid,
      providerUserId: data.providerUserId,
      bookingId: data.bookingId,
      amountMXN: data.amountMXN,
      channel: data.channel,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error procesando pago';
    throw new HttpsError('failed-precondition', message);
  }
});

export const calculateTaxiFareFn = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión para cotizar un viaje.');
  }

  const distanceKm = Number(request.data?.distanceKm);
  const durationMin = Number(request.data?.durationMin);
  const tier = String(request.data?.tier || 'hype_go') as TransportTier;

  if (!Number.isFinite(distanceKm) || !Number.isFinite(durationMin)) {
    throw new HttpsError('invalid-argument', 'distanceKm y durationMin deben ser numéricos.');
  }

  const userSnap = await getFirestore().collection('users').doc(request.auth.uid).get();
  const userData = userSnap.data() || {};
  const hasConciergeOrVip = userData.concierge_access === true || userData.is_vip === true;

  try {
    return calculateTaxiFare({
      distanceKm,
      durationMin,
      tier,
      hasConciergeOrVip,
    });
  } catch (err: any) {
    throw new HttpsError('permission-denied', err.message || 'No se pudo cotizar el viaje.');
  }
});
