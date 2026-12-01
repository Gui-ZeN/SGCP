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
  /**
   * A ação que abriu a consulta (01/12/2026): o mesmo texto já limpo do evento
   * ("tela #/selecoes", "janela Ficha da pessoa", "clique Buscar"…). "ao vivo"
   * = atualização que chegou depois, porque alguém mudou o dado.
   */
  o: string;
  /** Assinaturas abertas (onSnapshot). */
  a: number;
  /** Respostas do servidor que trouxeram documentos. */
  s: number;
  /** Documentos que vieram do servidor — o TETO das leituras cobradas. */
  d: number;
  /**
   * O PISO: na 1ª resposta, só o que mudou em relação ao cache (01/12/2026).
   * Quando o SDK retoma a consulta (F5 em até ~30 min, outra aba) o servidor
   * cobra só o que mudou, e `d` conta a lista inteira; o cobrado fica entre
   * `dm` e `d`, e a métrica do Google por minuto diz onde.
   */
  dm: number;
  /** Leituras avulsas (getDocs) e os documentos delas. */
  g: number;
  gd: number;
}

/** Assinaturas da MESMA consulta num minuto a partir das quais é loop. */
export const ASSINATURAS_DE_LOOP = 10;
/** A regra de /uso aceita no máximo 100 itens em `leituras`. */
export const MAX_LEITURAS = 100;
export const AO_VIVO = 'ao vivo';

let contas = new Map<string, LeituraDaConsulta>();
const recentes = new Map<string, number[]>();
const alarmadoEm = new Map<string, number>();
let aoAlarme: ((q: string, n: number) => void) | null = null;
let origem = 'inicio';

export const ouvirAlarme = (f: ((q: string, n: number) => void) | null) => { aoAlarme = f; };
/** lib/uso.ts avisa a cada ação da pessoa; o texto chega já limpo. */
export const marcarOrigem = (o: string) => { origem = o.slice(0, 80); };
export const origemAtual = () => origem;

const conta = (q: string, o: string) => {
  const k = q + '\u0000' + o;
  let c = contas.get(k);
  if (!c) { c = { q, o, a: 0, s: 0, d: 0, dm: 0, g: 0, gd: 0 }; contas.set(k, c); }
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

export function registrarAssinatura(q: string, agora = Date.now(), o = origem) {
  conta(q, o).a++;
  const lista = (recentes.get(q) || []).filter(t => agora - t < 60_000);
  lista.push(agora);
  recentes.set(q, lista);
  const ultimo = alarmadoEm.get(q);
  if (lista.length >= ASSINATURAS_DE_LOOP && (ultimo === undefined || agora - ultimo > 60_000)) {
    alarmadoEm.set(q, agora);
    aoAlarme?.(q, lista.length);
  }
}

/** `o`: a origem guardada quando a consulta abriu (a 1ª resposta) ou AO_VIVO. `minimo`: ver `dm`. */
export function registrarResposta(q: string, docs: number, o = origem, minimo = docs) {
  if (!docs) return;
  const c = conta(q, o);
  c.s++; c.d += docs; c.dm += Math.min(minimo, docs);
}

export function registrarLeituraAvulsa(q: string, docs: number, o = origem) {
  const c = conta(q, o);
  c.g++; c.gd += docs;
}

/**
 * O que juntou desde o último lote; zera. Passou de 100 (a regra recusaria o
 * lote INTEIRO): ficam as 99 que mais leram e o resto vira uma linha só.
 */
export function esvaziarLeituras(): LeituraDaConsulta[] {
  let saida = [...contas.values()];
  contas = new Map();
  if (saida.length > MAX_LEITURAS) {
    saida.sort((x, y) => (y.d + y.gd) - (x.d + x.gd) || y.a - x.a);
    const resto = saida.slice(MAX_LEITURAS - 1).reduce((t, c) => ({ ...t, a: t.a + c.a, s: t.s + c.s, d: t.d + c.d, dm: t.dm + c.dm, g: t.g + c.g, gd: t.gd + c.gd }),
      { q: '(outras)', o: '(várias)', a: 0, s: 0, d: 0, dm: 0, g: 0, gd: 0 });
    saida = [...saida.slice(0, MAX_LEITURAS - 1), resto];
  }
  return saida;
}
