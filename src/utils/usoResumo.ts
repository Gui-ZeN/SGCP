/**
 * Resumo do registro de uso por pessoa (Admin › Uso, 18/11/2026): tempo em
 * cada tela, cliques, erros, alarmes de loop e as consultas que mais leram.
 */
import type { EventoDeUso } from '../lib/uso';
import type { LeituraDaConsulta } from '../lib/usoLeituras';

/** Como está no banco: os lotes de antes de 01/12/2026 não têm a origem (`o`) nem o piso (`dm`). */
export type LeituraGravada = Omit<LeituraDaConsulta, 'o' | 'dm'> & { o?: string; dm?: number };
/** No resumo por pessoa, cada consulta junta todas as origens. */
type LeituraSomada = Omit<LeituraDaConsulta, 'o' | 'dm'>;

export interface LoteDeUso {
  email: string;
  sessao: string;
  escopo?: string | null;
  de: number;
  ate: number;
  eventos: EventoDeUso[];
  leituras: LeituraGravada[];
}

export interface UsoDaPessoa {
  email: string;
  sessoes: number;
  inicio: number;
  fim: number;
  /** Tempo com a aba à vista, sem os silêncios de mais de 5 min. */
  ativoMs: number;
  telas: { r: string; ms: number }[];
  cliques: number;
  erros: number;
  alarmes: number;
  /** Teto estimado dos documentos recebidos (não é a cobrança). */
  docsLidos: number;
  /** Escutas abertas + leituras avulsas: o que o alarme de loop conta. */
  consultasAbertas: number;
  consultas: LeituraSomada[];
  eventos: (EventoDeUso & { sessao: string })[];
}

/**
 * Silêncio (sem clique nem troca de tela) conta no MÁXIMO isto: ler uma tela
 * por 3 min é uso; 2 h com a aba aberta na hora do almoço não é.
 */
export const OCIOSO_MS = 5 * 60_000;

/** Soma de intervalos sem contar duas vezes o que se sobrepõe (duas abas abertas ao mesmo tempo). */
function uniao(intervalos: [number, number][]): number {
  let total = 0, fim = -Infinity;
  for (const [a, b] of [...intervalos].sort((x, y) => x[0] - y[0])) {
    if (b <= fim) continue;
    total += b - Math.max(a, fim);
    fim = b;
  }
  return total;
}

export function resumirUso(lotes: LoteDeUso[]): UsoDaPessoa[] {
  const porPessoa = new Map<string, LoteDeUso[]>();
  for (const l of lotes) (porPessoa.get(l.email) || porPessoa.set(l.email, []).get(l.email)!).push(l);

  return [...porPessoa.entries()].map(([email, seus]) => {
    const telas = new Map<string, number>();
    const consultas = new Map<string, LeituraSomada>();
    const eventos: UsoDaPessoa['eventos'] = [];
    const vistos: [number, number][] = [];

    const porSessao = new Map<string, LoteDeUso[]>();
    for (const l of seus) (porSessao.get(l.sessao) || porSessao.set(l.sessao, []).get(l.sessao)!).push(l);
    for (const [sessao, ls] of porSessao) {
      const evs = ls.flatMap(l => l.eventos || []).sort((a, b) => a.t - b.t);
      const fimDaSessao = Math.max(...ls.map(l => l.ate));
      let tela = '', visivel = true, ultimo = evs[0]?.t ?? fimDaSessao;
      const somar = (ate: number) => {
        const ms = Math.min(Math.max(ate - ultimo, 0), OCIOSO_MS);
        if (visivel && tela && ms) { telas.set(tela, (telas.get(tela) || 0) + ms); vistos.push([ultimo, ultimo + ms]); }
      };
      for (const e of evs) {
        somar(e.t);
        if (e.k === 'tela') tela = e.r;
        else if (e.k === 'oculta') visivel = false;
        else if (e.k === 'visivel') visivel = true;
        ultimo = e.t;
        eventos.push({ ...e, sessao });
      }
      somar(fimDaSessao);
    }
    for (const l of seus) for (const c of l.leituras || []) {
      const t = consultas.get(c.q) || { q: c.q, a: 0, s: 0, d: 0, g: 0, gd: 0 };
      t.a += c.a; t.s += c.s; t.d += c.d; t.g += c.g; t.gd += c.gd;
      consultas.set(c.q, t);
    }
    const lista = [...consultas.values()].sort((a, b) => (b.d + b.gd) - (a.d + a.gd));
    eventos.sort((a, b) => a.t - b.t);
    return {
      email,
      sessoes: porSessao.size,
      inicio: Math.min(...seus.map(l => l.de)),
      fim: Math.max(...seus.map(l => l.ate)),
      ativoMs: uniao(vistos),
      telas: [...telas.entries()].map(([r, ms]) => ({ r, ms })).sort((a, b) => b.ms - a.ms),
      cliques: eventos.filter(e => e.k === 'clique').length,
      erros: eventos.filter(e => e.k === 'erro').length,
      alarmes: eventos.filter(e => e.k === 'alarme').length,
      docsLidos: lista.reduce((s, c) => s + c.d + c.gd, 0),
      consultasAbertas: lista.reduce((s, c) => s + c.a + c.g, 0),
      consultas: lista,
      eventos,
    };
  // ⚠️ Pelo que se mede com certeza (04/12/2026): alarmes e consultas abertas.
  // `docsLidos` é só TETO — o banco Enterprise cobra por varredura e por
  // documento lido pelo índice, e o cache reaproveita; a conta real é a do
  // Firebase. Ordenar por ele punha no topo quem só reabriu o sistema.
  }).sort((a, b) => b.alarmes - a.alarmes || b.consultasAbertas - a.consultasAbertas || b.docsLidos - a.docsLidos);
}
