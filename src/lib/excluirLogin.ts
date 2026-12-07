/**
 * Apaga a conta de login (Firebase Auth) de quem foi excluído em
 * Admin › Usuários, pela rota `/api/excluir-login` (07/12/2026; travas lá).
 *
 * Chamar DEPOIS de apagar `usuarios/{email}`: com o cadastro ainda no banco a
 * rota recusa (409). Repetir é seguro: volta `apagadas: 0` se já não há conta.
 */
import { auth, isFirebaseEnabled } from './firebase';

export async function excluirLogin(email: string): Promise<{ apagadas: number }> {
  if (!isFirebaseEnabled || !auth?.currentUser) throw new Error('Sem sessão: saia e entre de novo.');
  // Tempo-limite: a tela "Bloqueando…" não fica presa se o servidor não responder.
  const pedir = async (renovar: boolean) => fetch('/api/excluir-login', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await auth!.currentUser!.getIdToken(renovar)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
    signal: AbortSignal.timeout(20_000),
  });
  let r = await pedir(false);
  // Token vencido no cache: renova uma vez antes de desistir.
  if (r.status === 401) r = await pedir(true);
  const corpo = await r.json().catch(() => null) as { apagadas?: number; erro?: string } | null;
  if (r.ok && typeof corpo?.apagadas === 'number') return { apagadas: corpo.apagadas };
  if (r.status === 401) throw new Error('Sua sessão expirou: saia e entre de novo.');
  if ([400, 403, 409].includes(r.status) && corpo?.erro) throw new Error(corpo.erro.charAt(0).toUpperCase() + corpo.erro.slice(1) + '.');
  throw new Error('Não deu para apagar o login. Tente de novo em instantes.');
}
