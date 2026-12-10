import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  db, 
  isFirebaseEnabled, 
  collection,
  onSnapshot,
  addDoc,
  getDocs,
  query,
  where
} from '../lib/firebase';
import type { Escopo } from '../utils/unidade';

export interface SystemLog {
  id: string;
  timestamp: string; // ISO String
  usuario: string; // Email of the user who performed the log
  /** EXPORTOU (03/12/2026): download de planilha com nomes — fica na auditoria, fora do relato do dia. */
  acao: 'CRIOU' | 'ALTEROU' | 'EXCLUIU' | 'SINALIZOU' | 'EXPORTOU';
  modulo: 'Vagas' | 'Sedes' | 'Regiões' | 'Cargos' | 'Setores' | 'Usuários' | 'Treinamentos' | 'Experiências' | 'Entrevistas' | 'Turnover' | 'Integrações' | 'Consultas' | 'Organograma' | 'Resumo do Dia' | 'Seleções' | 'Candidatos' | 'Indicadores';
  detalhes: string;
  regiao?: string; // região de quem realizou a ação (histórico; o recorte agora é o `escopo`)
  /** Unidade do log — a regra do banco só entrega ao Coordenador a dele. */
  escopo?: Escopo;
  /** Campos da ação, para o relato diário escrever frases. Ver `logAction`. */
  ref?: Record<string, string | number>;
}

const LOCAL_STORAGE_KEY = 'ats_system_logs_fallback';

/**
 * Janela AO VIVO dos logs (16/10/2026). O log cresce sem parar (~800 por mês
 * em out/2026) e era lido inteiro a cada abertura de Vagas, Resumo ou Admin.
 * A escuta passa a trazer só os últimos 45 dias — o histórico das vagas em
 * andamento e a auditoria do dia a dia. O resto vem SOB DEMANDA, uma leitura
 * só (`carregarAnteriores`): o ano, para o acumulado do Resumo do Dia; tudo,
 * para a Auditoria, a vaga antiga e a reconstrução de pausas.
 */
const DIAS_AO_VIVO = 45;
export type AlcanceLogs = 'recentes' | 'ano' | 'tudo';
/**
 * A faixa [desde, ate) de logs que ainda falta buscar para chegar ao pedido.
 * null = já está carregado; 'nada' = o pedido já cabe na janela ao vivo (ex.:
 * em janeiro, o "ano" inteiro está nos 45 dias). Datas em ISO (comparam como texto).
 */
export function faixaQueFalta(alcance: AlcanceLogs, pedido: 'ano' | 'tudo', corte: string, inicioDoAno: string):
  { desde: string; ate: string } | 'nada' | null {
  if (alcance === 'tudo' || (alcance === 'ano' && pedido === 'ano')) return null;
  // 'tudo' depois de 'ano' só busca o que vem antes do ano (ou da janela, se ela começa antes).
  const ate = alcance === 'ano' && inicioDoAno < corte ? inicioDoAno : corte;
  const desde = pedido === 'ano' ? inicioDoAno : '';
  return desde && desde >= ate ? 'nada' : { desde, ate };
}

const porData = (a: SystemLog, b: SystemLog) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();

/** ISO (UTC) da meia-noite de Fortaleza do dia de `agora` — UTC−3 fixo, sem horário de verão. */
export function inicioDoDiaEmFortaleza(agora: number = Date.now()): string {
  const FUSO = 3 * 36e5;
  const local = new Date(agora - FUSO);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + FUSO).toISOString();
}

/** Junta listas de logs sem repetir `id`, por data desc. */
export function juntarLogs(...listas: SystemLog[][]): SystemLog[] {
  const vistos = new Set<string>();
  return listas.flat().filter(l => !vistos.has(l.id) && !!vistos.add(l.id)).sort(porData);
}

const UNIDADES: Escopo[] = ['colegio', 'universidade'];

/**
 * ⚠️ Escuta só do DIA (03/12/2026). O banco é Enterprise: cada (re)conexão da
 * escuta, depois de ~30 min parada, paga de novo cada documento — a escuta de
 * 45 dias do Coordenador do Colégio custava ~2,7 mil unidades por reconexão. O
 * log é imutável (regras: update/delete = false), então o passado [corte,
 * inicioHoje) é lido UMA vez; só o que começa em `inicioHoje` fica escutado.
 * `inicioHoje` é o dia da ABERTURA: sessão que vira a meia-noite segue
 * escutando dois dias, o que é certo (não perde o log novo) e barato.
 *
 * Coordenador: `escopo ==` (índice escopo+timestamp). Administrador: `escopo in
 * [colegio, universidade]`, na escuta e no passado, para usar o mesmo índice —
 * todo log gravado por `logAction` leva escopo, e a contagem de 03/12/2026 nos
 * 45 dias (2.689 + 2.277 = 4.966 = tudo da janela) não achou log sem escopo. Os
 * legados sem escopo são mais antigos e vêm por `carregarAnteriores`, sem filtro.
 *
 * ⚠️ Só a escuta do dia (07/12/2026): o passado de 45 dias saiu para
 * `lerPassadoDosLogs`, lido só quando alguém precisa dele (Auditoria, histórico
 * de vaga, Resumo do Dia sem o acumulado gravado). O Resumo com acumulado não
 * precisa — eram ~2,5 mil leituras por sessão só por abri-lo.
 */
const listaDeLogs = (snap: any) => { const l: SystemLog[] = []; snap.forEach((d: any) => l.push({ ...d.data(), id: d.id } as SystemLog)); return l; };

export function abrirLogs(
  fs: { db: any; collection: any; query: any; where: any; onSnapshot: any },
  { leitura, inicioHoje }: { leitura: Escopo | null; inicioHoje: string },
  { aoHoje, aoErro }: { aoHoje: (l: SystemLog[]) => void; aoErro: (e: any) => void }
): () => void {
  return fs.onSnapshot(
    fs.query(fs.collection(fs.db, 'logs'), fs.where('escopo', leitura ? '==' : 'in', leitura || UNIDADES), fs.where('timestamp', '>=', inicioHoje)),
    (snap: any) => aoHoje(listaDeLogs(snap)),
    aoErro
  );
}

/** O passado [corte, inicioHoje), lido UMA vez (com uma 2ª tentativa). Devolve o "fechar". */
export function lerPassadoDosLogs(
  fs: { db: any; collection: any; query: any; where: any; getDocs: any },
  { leitura, corte, inicioHoje, modulo }: { leitura: Escopo | null; corte: string; inicioHoje: string; modulo?: string },
  { aoPassado, aoErroPassado }: { aoPassado: (l: SystemLog[]) => void; aoErroPassado: (e: any) => void }
): () => void {
  let vivo = true;
  const lerPassado = () => fs.getDocs(fs.query(fs.collection(fs.db, 'logs'), fs.where('escopo', leitura ? '==' : 'in', leitura || UNIDADES),
    ...(modulo ? [fs.where('modulo', '==', modulo)] : []),
    fs.where('timestamp', '>=', corte), fs.where('timestamp', '<', inicioHoje)));
  // ⚠️ Sem o passado o relato do dia soma mês/ano errado e "Recalcular pausas"
  // gravaria com 45 dias faltando (auditoria 03/12/2026): uma 2ª tentativa e,
  // falhando, ERRO sinalizado — nunca "pronto com só o dia".
  lerPassado()
    .catch(() => (vivo ? lerPassado() : Promise.reject(new Error('fechado'))))
    .then((snap: any) => { if (vivo) aoPassado(listaDeLogs(snap)); })
    .catch((e: any) => {
      if (!vivo) return;
      console.warn('Erro ao ler os logs anteriores a hoje:', e);
      aoErroPassado(e);
    });
  return () => { vivo = false; };
}

export const MSG_ERRO_PASSADO = 'Não foi possível carregar o histórico dos últimos dias. Recarregue a página.';

/**
 * Espera a leitura do passado [corte, hoje). `carregarAnteriores` passa por ela:
 * quem chama logo ao abrir a tela (o "ano" do Resumo) espera em vez de falhar;
 * quem chama depois de uma falha recebe o erro — "Recalcular pausas" não grava
 * com os 45 dias faltando.
 */
export function esperaDoPassado() {
  let chegou!: () => void, falhou!: () => void;
  const promessa = new Promise<void>((res, rej) => { chegou = res; falhou = () => rej(new Error(MSG_ERRO_PASSADO)); });
  promessa.catch(() => {}); // sem "unhandled rejection" se ninguém esperar
  return { promessa, chegou, falhou };
}
export async function aposOPassado(espera: { promessa: Promise<void> } | null): Promise<void> {
  if (!espera) throw new Error('O histórico dos últimos dias ainda não começou a carregar. Tente de novo em instantes.');
  await espera.promessa;
}

/** O que o relato do dia pode usar: nada enquanto carrega ou se o passado falhou. */
export function logsParaRelato<T>(logs: T[], loading: boolean, erroPassado: string | null): T[] | undefined {
  return loading || erroPassado ? undefined : logs;
}

/**
 * `isolamento.leitura`: unidade de quem lê (null = Administrador, lê tudo). O
 * Coordenador pede ao banco só os logs da unidade dele — a regra nega o resto.
 * `isolamento.autor`: unidade gravada nos logs, quando a ação não diz outra.
 */
export function useLogs(
  currentUser: any,
  canSeeLogs: boolean = false,
  actorRegiao: string = '',
  isolamento: { leitura: Escopo | null; autor: Escopo; pronto: boolean } = { leitura: null, autor: 'colegio', pronto: true },
  /**
   * Ler também o passado de 45 dias. Só liga (quem chama o mantém ligado depois).
   * 'Vagas' (10/12/2026): só o log do módulo Vagas — o histórico de uma vaga
   * aberta lia ~2,7 mil logs da unidade para mostrar 12 linhas; assim ~480. Se
   * depois pedirem tudo (Auditoria, Resumo sem acumulado), relê o passado inteiro.
   */
  comPassado: boolean | 'Vagas' = true
) {
  const [recentes, setRecentes] = useState<SystemLog[]>([]);
  const [anteriores, setAnteriores] = useState<SystemLog[]>([]);
  const [alcance, setAlcance] = useState<AlcanceLogs>('recentes');
  // `loading` = falta o dia, ou falta o passado que foi pedido.
  const [hojePronto, setHojePronto] = useState(false);
  const [lendoPassado, setLendoPassado] = useState(false);
  const loading = !hojePronto || lendoPassado;
  const [usingFirebase, setUsingFirebase] = useState(isFirebaseEnabled);
  // ISO de 45 dias atrás, fixo na sessão: a janela não "anda" sozinha (e o que
  // fica antes dela já está em `anteriores` se alguém pediu).
  const corte = useMemo(() => new Date(Date.now() - DIAS_AO_VIVO * 864e5).toISOString(), []);
  // Fixo na sessão, como o corte: o "hoje" da abertura (ver abrirLogs).
  const inicioHoje = useMemo(() => inicioDoDiaEmFortaleza(), []);
  // `recentes` = escuta desde inicioHoje (ou o fallback local); `passado` = [corte, inicioHoje), lido uma vez.
  const [passado, setPassado] = useState<SystemLog[]>([]);
  const [erroPassado, setErroPassado] = useState<string | null>(null);
  const esperaRef = useRef<ReturnType<typeof esperaDoPassado> | null>(null);
  const logs = useMemo(() => juntarLogs(recentes, passado, anteriores), [recentes, passado, anteriores]);
  const setLogs = setRecentes;
  const recentesRef = useRef(recentes); recentesRef.current = recentes;
  const passadoRef = useRef(passado); passadoRef.current = passado;
  const anterioresRef = useRef(anteriores); anterioresRef.current = anteriores;

  // A escuta do dia.
  useEffect(() => {
    if (isFirebaseEnabled && db && currentUser && canSeeLogs) {
      if (!isolamento.pronto) return;
      setHojePronto(false);
      return abrirLogs({ db, collection, query, where, onSnapshot }, { leitura: isolamento.leitura, inicioHoje }, {
        aoHoje: (l) => { setLogs(l.sort(porData)); setHojePronto(true); },
        aoErro: (error) => {
          // Não lançar aqui: lançar (handleFirestoreError) impedia o loadLocalFallback
          // de rodar, deixando a tela de logs presa em "carregando".
          console.warn('Erro ao ler logs do Firestore, usando local fallback:', error);
          loadLocalFallback();
        },
      });
    } else {
      loadLocalFallback();
    }
  }, [currentUser, canSeeLogs, isolamento.leitura, isolamento.pronto, inicioHoje]);

  // O passado [corte, hoje), uma leitura, só quando pedido (`comPassado`).
  useEffect(() => {
    if (!(isFirebaseEnabled && db && currentUser && canSeeLogs && isolamento.pronto && comPassado)) return;
    setLendoPassado(true);
    const espera = esperaDoPassado();
    esperaRef.current = espera;
    setErroPassado(null);
    const parar = lerPassadoDosLogs({ db, collection, query, where, getDocs }, { leitura: isolamento.leitura, corte, inicioHoje, modulo: comPassado === 'Vagas' ? 'Vagas' : undefined }, {
      // O ref antes do "chegou": quem espera roda antes do próximo render.
      aoPassado: (l) => { passadoRef.current = l; setPassado(l); espera.chegou(); setLendoPassado(false); },
      aoErroPassado: () => { setErroPassado(MSG_ERRO_PASSADO); espera.falhou(); setLendoPassado(false); },
    });
    // Fechou antes do passado chegar: quem esperava recebe erro, não fica preso.
    return () => { parar(); espera.falhou(); setLendoPassado(false); };
  }, [currentUser, canSeeLogs, isolamento.leitura, isolamento.pronto, corte, inicioHoje, comPassado]);

  /**
   * Busca, UMA vez, os logs anteriores à janela ao vivo: 'ano' (desde 1º de
   * janeiro) ou 'tudo'. Devolve a lista completa até ali — quem precisa dela
   * na hora (reconstrução de pausas) não espera o próximo render.
   */
  const alcanceRef = useRef(alcance); alcanceRef.current = alcance;
  const carregarAnteriores = async (pedido: 'ano' | 'tudo'): Promise<SystemLog[]> => {
    const atual = () => juntarLogs(recentesRef.current, passadoRef.current, anterioresRef.current);
    if (!isFirebaseEnabled || !db || !currentUser || !canSeeLogs) return atual();
    await aposOPassado(esperaRef.current); // sem os 45 dias, recusa (lança) em vez de devolver lista furada
    const faixa = faixaQueFalta(alcanceRef.current, pedido, corte, `${new Date().getFullYear()}-01-01`);
    if (!faixa) return atual();
    // Marca já (ref): duas chamadas seguidas não buscam a mesma faixa duas vezes.
    alcanceRef.current = pedido;
    if (faixa === 'nada') { setAlcance(pedido); return atual(); }
    const { desde, ate } = faixa;
    const filtros = [
      ...(isolamento.leitura ? [where('escopo', '==', isolamento.leitura)] : []),
      where('timestamp', '<', ate),
      ...(desde ? [where('timestamp', '>=', desde)] : []),
    ];
    const snap = await getDocs(query(collection(db, 'logs'), ...filtros));
    const novos: SystemLog[] = [];
    snap.forEach((d: any) => novos.push({ ...d.data(), id: d.id } as SystemLog));
    const juntos = [...anterioresRef.current, ...novos].sort(porData);
    setAnteriores(juntos);
    setAlcance(pedido);
    return juntarLogs(recentesRef.current, passadoRef.current, juntos);
  };

  const loadLocalFallback = () => {
    setUsingFirebase(false);
    setPassado([]);
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as SystemLog[];
        parsed.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setLogs(parsed);
      } catch (err) {
        setLogs([]);
      }
    } else {
      setLogs([]);
    }
    setHojePronto(true);
  };

  // Add a helper operation to write logs easily
  /**
   * @param opcoes.ref  os CAMPOS da ação (cargo, sede, números, nome do item).
   *   É deles que o relato diário por pessoa monta as frases — o texto de
   *   `detalhes` é para o histórico do Admin, e reaproveitá-lo no e-mail fez o
   *   relatório "parecer log". Campo vazio é removido: o Firestore recusa
   *   `undefined` e a gravação do log inteiro falharia por causa dele.
   *   (Substitui o antigo `overrideUser`, que nenhuma chamada usava.)
   * @param opcoes.escopo  unidade do REGISTRO afetado, quando a ação a conhece
   *   (o Admin mexe nas duas). Sem ela, vale a unidade de quem age.
   */
  const logAction = async (
    acao: SystemLog['acao'],
    modulo: SystemLog['modulo'],
    detalhes: string,
    opcoes: { ref?: Record<string, string | number | undefined | null>; escopo?: Escopo } = {}
  ) => {
    // Determine current user performing the action
    const email = currentUser?.email || 'sistema';
    const timestamp = new Date().toISOString();

    const ref = Object.fromEntries(
      Object.entries(opcoes.ref || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
    ) as Record<string, string | number>;

    const novoLog: Omit<SystemLog, 'id'> = {
      timestamp,
      usuario: email,
      acao,
      modulo,
      detalhes,
      regiao: actorRegiao || '',
      escopo: opcoes.escopo || isolamento.autor,
      ...(Object.keys(ref).length ? { ref } : {}),
    };

    if (isFirebaseEnabled && db) {
      try {
        const logsCollection = collection(db, 'logs');
        await addDoc(logsCollection, novoLog);
      } catch (error: any) {
        // ⚠️ Antes ia para o localStorage em silêncio: o log some no F5 e a
        // trilha de auditoria fica furada sem ninguém saber (revisão de
        // segurança de 14/10/2026). Agora a falha aparece para quem agiu.
        console.error("Erro ao persistir log no Firestore:", error);
        throw new Error(`A alteração foi gravada, mas o registro dela no histórico falhou (${error?.code || error?.message || error}). Recarregue a página e confira.`);
      }
    } else {
      saveLocalLog(novoLog);
    }
  };

  const saveLocalLog = (novoLog: Omit<SystemLog, 'id'>) => {
    const newlyCreated: SystemLog = {
      id: `local_log_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      ...novoLog
    };
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    let currentLogs: SystemLog[] = [];
    if (stored) {
      try {
        currentLogs = JSON.parse(stored) as SystemLog[];
      } catch (e) {}
    }
    const updatedList = [newlyCreated, ...currentLogs];
    // Cap system logs locally at 500 to prevent local storage quota issues
    const cappedList = updatedList.slice(0, 500);
    setLogs(cappedList);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cappedList));
  };

  return {
    logs,
    loading,
    /** Só a escuta do dia ainda não chegou (o passado pode nem ter sido pedido). */
    carregandoHoje: !hojePronto,
    /** Início (ISO) do dia da abertura — onde a escuta começa. */
    inicioHoje,
    /** Mensagem quando a leitura dos dias anteriores a hoje falhou (já com 2ª tentativa). */
    erroPassado,
    usingFirebase,
    logAction,
    /** Até onde os logs carregados vão: os 45 dias ao vivo, o ano, ou tudo. */
    alcance: isFirebaseEnabled ? alcance : 'tudo' as AlcanceLogs,
    /** Data (ISO) em que começa a janela ao vivo. */
    corte,
    carregarAnteriores,
  };
}
