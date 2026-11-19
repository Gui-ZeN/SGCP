/**
 * Leituras do banco por consulta (registro de uso, 18/11/2026). Uma sessão da
 * Universidade ficou meia hora re-assinando uma lista — 1,28 milhão de
 * leituras numa hora — e de fora não dava para saber qual. `lib/firebase.ts`
 * conta aqui toda assinatura e toda leitura; `lib/uso.ts` esvazia a cada lote.
 *
 * A chave da consulta leva a coleção e os CAMPOS filtrados, nunca os valores
 * (seriam nomes, telefones…) — só o de `escopo`, que é a unidade.
 */
export interface LeituraDaConsulta {
  /** Coleção + campos filtrados, ex.: "candidatos?escopo==universidade&dataISO>=". */
  q: string;
  /** Assinaturas abertas (onSnapshot). */
  a: number;
  /** Respostas do servidor que trouxeram documentos. */
  s: number;
  /** Documentos que vieram do servidor (≈ leituras cobradas). */
  d: number;
  /** Leituras avulsas (getDocs) e os documentos delas. */
  g: number;
  gd: number;
}

/** Assinaturas da MESMA consulta num minuto a partir das quais é loop. */
export const ASSINATURAS_DE_LOOP = 10;

let contas = new Map<string, LeituraDaConsulta>();
const recentes = new Map<string, number[]>();
const alarmadoEm = new Map<string, number>();
let aoAlarme: ((q: string, n: number) => void) | null = null;

export const ouvirAlarme = (f: ((q: string, n: number) => void) | null) => { aoAlarme = f; };

const conta = (q: string) => {
  let c = contas.get(q);
  if (!c) { c = { q, a: 0, s: 0, d: 0, g: 0, gd: 0 }; contas.set(q, c); }
  return c;
};

/** Coleção e campos da consulta, sem valores. Lê o interno do SDK: na dúvida, "?". */
export function chaveDaConsulta(ref: any): string {
  try {
    if (ref?.type === 'document') return 'doc:' + String(ref.path || '').split('/').slice(-2, -1)[0];
    const q = ref?._query;
    const segs: string[] = q?.path?.segments || String(ref?.path || '').split('/');
    const col = q?.collectionGroup || segs[segs.length - 1] || '?';
    const planos: any[] = [];
    const achatar = (f: any) => (f?.filters ? f.filters.forEach(achatar) : planos.push(f));
    (q?.filters || []).forEach(achatar);
    const filtros = planos.map(f => {
      const campo = (f?.field?.segments || []).join('.');
      return campo + (f?.op ?? '') + (campo === 'escopo' ? (f?.value?.stringValue ?? '') : '');
    });
    return col + (filtros.length ? '?' + filtros.join('&') : '');
  } catch {
    return '?';
  }
}

export function registrarAssinatura(q: string, agora = Date.now()) {
  conta(q).a++;
  const lista = (recentes.get(q) || []).filter(t => agora - t < 60_000);
  lista.push(agora);
  recentes.set(q, lista);
  const ultimo = alarmadoEm.get(q);
  if (lista.length >= ASSINATURAS_DE_LOOP && (ultimo === undefined || agora - ultimo > 60_000)) {
    alarmadoEm.set(q, agora);
    aoAlarme?.(q, lista.length);
  }
}

export function registrarResposta(q: string, docs: number) {
  if (!docs) return;
  const c = conta(q);
  c.s++; c.d += docs;
}

export function registrarLeituraAvulsa(q: string, docs: number) {
  const c = conta(q);
  c.g++; c.gd += docs;
}

/** O que juntou desde o último lote; zera. */
export function esvaziarLeituras(): LeituraDaConsulta[] {
  const saida = [...contas.values()];
  contas = new Map();
  return saida;
}
