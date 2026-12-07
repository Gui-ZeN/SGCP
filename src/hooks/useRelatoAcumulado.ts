import { useEffect, useMemo, useRef, useState } from 'react';
import { db, isFirebaseEnabled, collection, doc, getDoc, getDocs, query, where } from '../lib/firebase';
import { logNecessarioDesde, VERSAO_REGRA, type ResumoAcumulado } from '../utils/resumoDia';
import { juntarLogs, logsParaRelato, type SystemLog } from './useLogs';
import type { Escopo } from '../utils/unidade';

/**
 * O Resumo do Dia com o ACUMULADO GRAVADO (07/12/2026). O job das 18h grava,
 * por unidade e mês, o que já foi contado do log (`relatoAcumulado/{escopo}_{AAAA-MM}`).
 * Com ele, a tela não relê o log do ano nem os 45 dias: lê os resumos de
 * janeiro até o mês do dia exibido (um `get` por id — a regra nega `list`) e
 * só o log que eles ainda não cobrem (`logNecessarioDesde`), numa leitura.
 *
 * Sem resumo válido para o dia (nenhum, ou de outra versão da regra), cai no
 * caminho antigo: os 45 dias + o ano (`carregarAnteriores('ano')`). Erro ou
 * permissão negada ao ler os resumos: caminho antigo até recarregar a página.
 */

export const MSG_ERRO_FAIXA = 'Não foi possível carregar o registro do sistema para este dia. Troque de dia ou recarregue a página.';
export const MSG_ERRO_ANO = 'Não foi possível carregar o histórico do ano para o acumulado. Recarregue a página.';

const UNIDADES: Escopo[] = ['colegio', 'universidade'];
export const escoposDoLeitor = (leitura: Escopo | null): Escopo[] => (leitura ? [leitura] : UNIDADES);

/** Os ids dos resumos de janeiro até o mês de `dia` (DD/MM/AAAA), de cada unidade. */
export function idsDoAcumulado(escopos: string[], dia: string): string[] {
  const [, mm, aaaa] = dia.split('/');
  const ids: string[] = [];
  for (const escopo of escopos) {
    for (let m = 1; m <= Number(mm); m++) ids.push(`${escopo}_${aaaa}-${String(m).padStart(2, '0')}`);
  }
  return ids;
}

/** Os resumos que contam: existentes e da versão da regra desta tela. */
export const resumosDaVersao = (docs: (ResumoAcumulado | null | undefined)[]): ResumoAcumulado[] =>
  docs.filter((d): d is ResumoAcumulado => !!d && d.versaoRegra === VERSAO_REGRA);

/** Meia-noite de Fortaleza (UTC−3 fixo) de DD/MM/AAAA, em ISO. `mais` dias depois. */
export function inicioDoDiaBR(dia: string, mais = 0): string {
  const [d, m, a] = dia.split('/').map(Number);
  return new Date(Date.UTC(a, m - 1, d + mais) + 3 * 36e5).toISOString();
}

export interface Faixa { de: string; ate: string }

/**
 * O log que falta ler para o relato de `dia`: de `desde` até o fim de `dia`,
 * sem o que a escuta já traz (de `inicioHoje` em diante). Depois de `dia` não
 * importa — o relato só conta até ele. null = nada a ler.
 */
export function faixaDoRelato(desde: string, dia: string, inicioHoje: string): Faixa | null {
  const de = inicioDoDiaBR(desde);
  const fimDoDia = inicioDoDiaBR(dia, 1);
  const ate = fimDoDia < inicioHoje ? fimDoDia : inicioHoje;
  return de < ate ? { de, ate } : null;
}

export const faixaCoberta = (f: Faixa, lidas: Faixa[]) => lidas.some(l => l.de <= f.de && l.ate >= f.ate);
const chave = (f: Faixa) => `${f.de}|${f.ate}`;

/** Qual caminho o relato segue. null = os resumos ainda não chegaram. */
export function caminhoDoRelato(erroBase: boolean, base: ResumoAcumulado[] | undefined): 'base' | 'fallback' | null {
  if (erroBase) return 'fallback';
  if (!base) return null;
  return base.length ? 'base' : 'fallback';
}

/**
 * O relato só aparece com tudo de que ele precisa — senão o acumulado sai
 * menor que o real sem ninguém perceber. `pronto` false e `erro` null = carregando.
 */
export function estadoDoRelato(e: {
  caminho: 'base' | 'fallback' | null;
  carregandoHoje: boolean;
  faixa: Faixa | null; lidas: Faixa[]; faixaComErro: string | null;
  carregandoLogs: boolean; erroPassado: string | null; ano: 'lendo' | 'ok' | 'erro' | null;
}): { pronto: boolean; erro: string | null } {
  if (e.caminho === 'base') {
    if (e.faixa && e.faixaComErro === chave(e.faixa)) return { pronto: false, erro: MSG_ERRO_FAIXA };
    return { pronto: !e.carregandoHoje && (!e.faixa || faixaCoberta(e.faixa, e.lidas)), erro: null };
  }
  if (e.caminho === 'fallback') {
    const erro = e.erroPassado || (e.ano === 'erro' ? MSG_ERRO_ANO : null);
    return { pronto: !erro && e.ano === 'ok' && !e.carregandoLogs, erro };
  }
  return { pronto: false, erro: null };
}

export function useRelatoAcumulado({
  ativo, leitura, dia, inicioHoje, logs, carregandoHoje, carregandoLogs, erroPassado,
  semBase, aoFaltarBase, carregarAnteriores,
}: {
  /** Admin/Coordenador com o Resumo do Dia aberto e o log ligado. */
  ativo: boolean;
  leitura: Escopo | null;
  /** DD/MM/AAAA exibido no Resumo. */
  dia: string;
  inicioHoje: string;
  /** Os logs de `useLogs` (a escuta do dia e o que mais já estiver carregado). */
  logs: SystemLog[];
  carregandoHoje: boolean;
  carregandoLogs: boolean;
  erroPassado: string | null;
  /** Algum dia já caiu no caminho antigo (estado do App: liga os 45 dias em `useLogs`). */
  semBase: boolean;
  aoFaltarBase: () => void;
  carregarAnteriores: (pedido: 'ano') => Promise<unknown>;
}) {
  const escopos = useMemo(() => escoposDoLeitor(leitura), [leitura]);
  const ids = useMemo(() => idsDoAcumulado(escopos, dia), [escopos, dia]);

  // id → resumo (null = não existe). Pedido uma vez por sessão.
  const [docs, setDocs] = useState<Map<string, ResumoAcumulado | null>>(() => new Map());
  // Erro/permissão ao ler os resumos: caminho antigo até recarregar a página.
  const [erroBase, setErroBase] = useState(() => !isFirebaseEnabled || !db);
  const pedidos = useRef(new Set<string>());
  useEffect(() => {
    if (!ativo || erroBase) return;
    const faltam = ids.filter(id => !docs.has(id) && !pedidos.current.has(id));
    if (!faltam.length) return;
    faltam.forEach(id => pedidos.current.add(id));
    Promise.all(faltam.map(id => getDoc(doc(db, 'relatoAcumulado', id))
      .then((s: any) => [id, s.exists() ? (s.data() as ResumoAcumulado) : null] as const)))
      .then(pares => setDocs(m => { const n = new Map(m); for (const [id, d] of pares) n.set(id, d); return n; }))
      .catch(e => { console.warn('Acumulado do relato indisponível; lendo o log do ano:', e); setErroBase(true); });
  }, [ativo, erroBase, ids, docs]);

  const base = useMemo(
    () => (ids.every(id => docs.has(id)) ? resumosDaVersao(ids.map(id => docs.get(id))) : undefined),
    [ids, docs]
  );
  // Sem resumo válido PARA ESTE DIA (ex.: um dia do ano passado): caminho antigo
  // para ele; outro dia com resumo volta à base — o passado já lido fica.
  const caminho = caminhoDoRelato(erroBase, base);
  // O caminho antigo precisa dos 45 dias: o App liga o passado em `useLogs`.
  useEffect(() => { if (ativo && caminho === 'fallback' && !semBase) aoFaltarBase(); }, [ativo, caminho, semBase]);

  // Caminho com base: só o log que os resumos não cobrem, numa leitura por faixa.
  const faixa = useMemo(
    () => (caminho === 'base' && base ? faixaDoRelato(logNecessarioDesde(base, escopos, dia), dia, inicioHoje) : null),
    [caminho, base, escopos, dia, inicioHoje]
  );
  const [lidas, setLidas] = useState<Faixa[]>([]);
  const [logsLidos, setLogsLidos] = useState<SystemLog[]>([]);
  const [faixaComErro, setFaixaComErro] = useState<string | null>(null);
  const lendo = useRef(new Set<string>());
  useEffect(() => {
    if (!ativo || !faixa || faixaCoberta(faixa, lidas) || lendo.current.has(chave(faixa))) return;
    const f = faixa;
    lendo.current.add(chave(f));
    setFaixaComErro(null);
    const ler = () => getDocs(query(collection(db, 'logs'),
      where('escopo', leitura ? '==' : 'in', leitura || UNIDADES),
      where('timestamp', '>=', f.de), where('timestamp', '<', f.ate)));
    ler().catch(() => ler())
      .then((snap: any) => {
        const l: SystemLog[] = [];
        snap.forEach((d: any) => l.push({ ...d.data(), id: d.id } as SystemLog));
        setLogsLidos(a => juntarLogs(a, l));
        setLidas(a => [...a, f]);
      })
      .catch(e => { console.warn('Log do relato:', e); setFaixaComErro(chave(f)); })
      .finally(() => lendo.current.delete(chave(f)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, faixa, lidas]);

  // Caminho antigo: o ano inteiro, uma vez. Espera `semBase`: no render em que
  // ele liga, o efeito do passado em `useLogs` (chamado antes no App) roda antes
  // deste — e `carregarAnteriores` espera esses 45 dias.
  const [ano, setAno] = useState<'lendo' | 'ok' | 'erro' | null>(null);
  useEffect(() => {
    if (!ativo || caminho !== 'fallback' || !semBase || ano) return;
    setAno('lendo');
    carregarAnteriores('ano').then(() => setAno('ok'), e => { console.warn('Logs do ano:', e); setAno('erro'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, caminho, semBase, ano]);

  const { pronto, erro } = estadoDoRelato({ caminho, carregandoHoje, faixa, lidas, faixaComErro, carregandoLogs, erroPassado, ano });
  const comLidos = useMemo(() => juntarLogs(logs, logsLidos), [logs, logsLidos]);
  return {
    /** Para que dia `logs`/`base` valem — a tela confere antes de montar o relato. */
    dia,
    logs: !pronto ? undefined : caminho === 'base' ? comLidos : logsParaRelato(logs, carregandoLogs, erroPassado),
    base: caminho === 'base' ? base : undefined,
    erro,
  };
}
