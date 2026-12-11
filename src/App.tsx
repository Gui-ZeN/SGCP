/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef, Suspense, type ComponentType } from 'react';
import { dataISOLocal } from './utils/date';
import { lazyComRetry } from './lib/lazyComRetry';
import { useVagas } from './hooks/useVagas';
import { AddVacancyForm } from './components/AddVacancyForm';
import { HomeSection } from './components/HomeSection';
import { LoginPage } from './components/LoginPage';
// Seções pesadas carregadas sob demanda (code-splitting). Export nomeado → default.
const RecruitmentDashboard = lazyComRetry(() => import('./components/RecruitmentDashboard').then(m => ({ default: m.RecruitmentDashboard })));
const VacancyTable = lazyComRetry(() => import('./components/VacancyTable').then(m => ({ default: m.VacancyTable })));
const AdminPanel = lazyComRetry(() => import('./components/AdminPanel').then(m => ({ default: m.AdminPanel })));
import { useMetadata, type UserRole } from './hooks/useMetadata';
import { useLogs } from './hooks/useLogs';
import { useRelatoAcumulado } from './hooks/useRelatoAcumulado';
import { diaEmFortaleza } from './utils/resumoDia';
import { useRequisicoes } from './hooks/useRequisicoes';
import { useIntegracoes } from './hooks/useIntegracoes';
import { useConsultas } from './hooks/useConsultas';
import { useFuncionarios } from './hooks/useFuncionarios';
import { useOrganograma } from './hooks/useOrganograma';
import { useAtividades } from './hooks/useAtividades';
import { useCandidatos, lerCandidatosDasSelecoes } from './hooks/useCandidatos';
import { definirRegistroDeExportacao } from './utils/xlsxExporter';
import { excluirLogin } from './lib/excluirLogin';
import { recalculoDaSelecao, comGravacoesRecentes, naoContratadoDeFato, limparAoTrocarResultado, foiRemarcado, type GravacaoRecente } from './utils/candidatos';
import { selecaoDestino, novaSelecaoDaRemarcacao, jaConvocadaNoDestino, recusaDoDestino, selecoesConhecidas, extrasDaRemarcacao, aindaNaoVistas } from './utils/remarcacao';
import { atendeVaga, camposDoFormulario, origemDoSetor } from './utils/selecao';
import type { Candidato, Selecao, Vaga, Turnover, Treinamento, Participante } from './types';
import { salvarPresenca, apagarTurmaComPresenca, realinharPresenca } from './hooks/usePresencas';
import { apagarAnexosDaTurma } from './hooks/useAnexos';
import { novosConvocados } from './utils/bancoCandidatos';
import { ProvedorBanco, useNaoChamar } from './hooks/useBancoCandidatos';
import { FichaDaPessoa } from './components/banco/FichaDaPessoa';
import { useDiario } from './hooks/useDiario';
import { useMeuLog } from './hooks/useMeuLog';
import { useTarefasDiario } from './hooks/useTarefasDiario';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Bandeirinhas } from './components/Bandeirinhas';
import { LuzesNatal } from './components/LuzesNatal';
import { BootLoader } from './components/BootLoader';
import { LogoSGPC } from './components/LogoSGPC';
import { MenuLateral, type ItemMenu } from './components/MenuLateral';
import { Modal } from './components/ui/Modal';
import { lerRota, linkPara, type Aba, type ParametrosDaRota } from './lib/rotas';
import { vagaAtrasada, encerrada } from './utils/vaga';
import { SLA_META_DIAS } from './constants/hr';
import { ehSetembro } from './data/setembroAmarelo';
import { ehOutubro } from './data/outubroRosa';
import { ehNatal } from './data/natal';
import { useAppConfig } from './hooks/useAppConfig';
import { regiaoDaSede, sedeEhUniversidade, escoparVagasPorUnidade, escoparSedesPorUnidade, escoparListaPorUnidade, REGIAO_UNIVERSIDADE, escopoParaGravar, escopoPelaSelecao, vagaEhUniversidade, type Escopo } from './utils/unidade';
import { requisicaoParaVaga } from './utils/requisicao';

// Enfeites de época (sazonais). Para adicionar um novo: importe o componente e
// acrescente { id, nome, Comp, padrao } aqui — o admin liga/desliga no painel.
// `padrao` é SAZONAL: o enfeite liga sozinho no mês dele e some depois (o toggle
// do admin sempre vence). Comp = null → não é overlay; a seção o renderiza inline.
const mesAtual = new Date().getMonth(); // 0=jan … 5=jun (São João)

// Cor do ponto do toast por tipo. Vive aqui (e não repetida em cada render do
// toast) e aponta para os tokens semânticos — mesma fonte do resto do sistema.
const COR_TOAST: Record<string, string> = {
  error: 'var(--sgpc-erro, #ef4444)',
  success: 'var(--sgpc-sucesso, #10b981)',
  warning: 'var(--sgpc-alerta, #f59e0b)',
  info: 'var(--sgpc-info, #3b82f6)',
};
const ENFEITES: { id: string; nome: string; Comp: ComponentType | null; padrao: boolean }[] = [
  { id: 'sao-joao', nome: 'São João — bandeirinhas no topo', Comp: Bandeirinhas, padrao: mesAtual === 5 },
  { id: 'setembro-amarelo', nome: 'Setembro Amarelo — frase de acolhimento no Início', Comp: null, padrao: ehSetembro() },
  { id: 'outubro-rosa', nome: 'Outubro Rosa — frase no Início e o rosa como cor do sistema', Comp: null, padrao: ehOutubro() },
  { id: 'natal', nome: 'Natal — mensagem de fim de ano no Início e o verde-pinho como cor do sistema', Comp: null, padrao: ehNatal() },
  // Separado do 'natal' para o admin poder tirar as luzes e manter o resto.
  { id: 'natal-luzes', nome: 'Natal — fio de luzes no topo', Comp: LuzesNatal, padrao: ehNatal() },
];

/** Campanha que reskina o acento, na ordem de prioridade se duas estiverem ligadas.
 *  Os períodos não se cruzam (set, out, 1º/12–6/1): a ordem só decide quando o
 *  admin força uma fora de época. Natal na frente porque é a mais longa e
 *  atravessa a virada do ano. */
const CAMPANHAS: { id: string; nome: string; favicon: string }[] = [
  { id: 'natal', nome: 'Boas festas', favicon: '/logo-natal.svg' },
  { id: 'outubro-rosa', nome: 'Outubro Rosa', favicon: '/logo-outubro.svg' },
  { id: 'setembro-amarelo', nome: 'Setembro Amarelo', favicon: '/logo-setembro.svg' },
];

import { useOperationalModules } from './hooks/useOperationalModules';
import { prazosARecalcular } from './utils/date';
const TreinamentosSection = lazyComRetry(() => import('./components/TreinamentosSection').then(m => ({ default: m.TreinamentosSection })));
const ExperienciasSection = lazyComRetry(() => import('./components/ExperienciasSection').then(m => ({ default: m.ExperienciasSection })));
const EntrevistasSection = lazyComRetry(() => import('./components/EntrevistasSection').then(m => ({ default: m.EntrevistasSection })));
const TurnoverSection = lazyComRetry(() => import('./components/TurnoverSection').then(m => ({ default: m.TurnoverSection })));
const RequisicoesSection = lazyComRetry(() => import('./components/RequisicoesSection').then(m => ({ default: m.RequisicoesSection })));
const IntegracoesSection = lazyComRetry(() => import('./components/IntegracoesSection').then(m => ({ default: m.IntegracoesSection })));
const ConsultasSection = lazyComRetry(() => import('./components/ConsultasSection').then(m => ({ default: m.ConsultasSection })));
const SelecoesSection = lazyComRetry(() => import('./components/SelecoesSection').then(m => ({ default: m.SelecoesSection })));
const SelecoesModulo = lazyComRetry(() => import('./components/SelecoesModulo').then(m => ({ default: m.SelecoesModulo })));
const OrganogramaSection = lazyComRetry(() => import('./components/OrganogramaSection').then(m => ({ default: m.OrganogramaSection })));
import { 
  Briefcase, 
  BarChart3, 
  PlusCircle,
  Layers,
  Inbox,
  Loader2,
  GraduationCap,
  ClipboardList,
  Sheet,
  Users,
  Network,
  ShieldCheck,
  HeartCrack,
  Percent,
  User,
  Menu,
  House,
  UserPlus,
  Settings
} from 'lucide-react';
import { auth, googleProvider, isFirebaseEnabled, db, donoDoCache, registrarDonoDoCache, limparDadosDoNavegador } from './lib/firebase';
import { iniciarUso } from './lib/uso';
import { ERROS_DE_CONTA, mensagemDeErroLogin, mostrarAcessoNaoLiberado } from './lib/acessoLogin';
import { AcessoNaoLiberado } from './components/AcessoNaoLiberado';
import { signInWithPopup, signOut } from 'firebase/auth';

export default function App() {
  const [user, setUser] = useState<any>(null);
  // authReady: a verificação inicial de autenticação já concluiu (evita piscar a
  // tela de login para quem já está logado e evita travar no "Carregando").
  const [authReady, setAuthReady] = useState(false);
  // O cache deste navegador é de outra pessoa e não pôde ser apagado.
  const [cacheDeOutraPessoa, setCacheDeOutraPessoa] = useState(false);
  // Tema único: Suíço (International Typographic). Aplicado via data-theme na raiz.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'swiss');
    try { localStorage.setItem('sgcp_theme', 'swiss'); } catch (e) {}
  }, []);
  const [toast, setToast] = useState<{ message: string, type: 'error' | 'success' | 'info' | 'warning' } | null>(null);
  const [triggerAddModal, setTriggerAddModal] = useState(0);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importReplace, setImportReplace] = useState(false);
  const [importingSpreadsheet, setImportingSpreadsheet] = useState(false);
  const [importSelection, setImportSelection] = useState({
    vagas: true,
    treinamentos: true,
    entrevistas: true
  });

  const notify = (message: string, type: 'error' | 'success' | 'info' | 'warning' = 'info') => {
    setToast({ message, type });
    // Keep it readable and easily dismissible
    setTimeout(() => {
      setToast(prev => prev && prev.message === message ? null : prev);
    }, 6000);
  };

  const { 
    usuarios, 
    sedes, 
    regioes, 
    cargos, 
    setores,
    loading: loadingMetadata,
    cadastro,
    isAuthorized,
    userRole, 
    isAdmin, 
    isViewer,
    selectedRole,
    setSelectedRole,
    selectedSede,
    setSelectedSede,
    addUsuario, 
    updateUsuario,
    deleteUsuario, 
    addSede, 
    updateSede,
    deleteSede, 
    addRegiao, 
    updateRegiao,
    deleteRegiao, 
    addCargo,
    deleteCargo,
    addSetor,
    deleteSetor 
  } = useMetadata(user);

  // Isolamento Colégio × Universidade NO SERVIDOR (auditoria de 14/10/2026).
  // A unidade de quem lê é a do CADASTRO no banco (o campo que as regras usam),
  // não a sede escolhida na tela — o admin pode simular outra. Administrador
  // lê tudo (null). `escopoPronto` segura a leitura até o cadastro chegar: uma
  // leitura negada no primeiro instante jogaria o hook no modo offline.
  const meuCadastro = usuarios.find(u => (u.email || '').toLowerCase() === (user?.email || '').toLowerCase());
  // Papel do CADASTRO, não o `userRole` da tela: este começa como o salvo no
  // navegador e, no primeiro instante, um Coordenador ainda "era" Admin —
  // a leitura saía sem filtro, era negada e caía no modo offline.
  const escopoLeitor: Escopo | null = meuCadastro?.role === 'Administrador' ? null : (meuCadastro?.unidade || 'colegio');
  const escopoPronto = !isFirebaseEnabled || !!meuCadastro;
  // O mesmo recorte para todas as coleções isoladas (fase 3, 14/10/2026).
  const isolamento = { sedes: sedes || [], escopo: escopoLeitor, pronto: escopoPronto };
  // Registro de uso (18/11/2026, lib/uso.ts): liga quando o cadastro chega — a
  // regra só aceita o lote com a unidade do cadastro — e desliga ao sair.
  const temCadastro = !!meuCadastro;
  useEffect(() => {
    if (!user?.email || !temCadastro) return;
    return iniciarUso(user.email, escopoLeitor);
  }, [user?.email, temCadastro, escopoLeitor]);
  const { vagas, loading, usingFirebase, errorMessage, addVaga, addVagas, updateVaga, deleteVaga, importVagas, importarVagasAnuais, padronizarSetores } = useVagas(user, isolamento);
  // Unidade do LOG = a do registro afetado: o Admin mexe nas duas unidades, e a
  // sede escolhida na tela não diz de qual o registro é. Para os demais, dá a
  // própria (é o que a regra aceita).
  const unidadeDe = (r?: { escopo?: Escopo; sede?: string }) => r?.escopo ?? escopoParaGravar(escopoLeitor, sedes || [], r?.sede);
  const unidadeDaVaga = (v?: Partial<Vaga>) => v?.escopo ?? escopoLeitor
    ?? (v && vagaEhUniversidade({ origem: v.origem, sede: v.sede } as Vaga, sedes || []) ? 'universidade' : 'colegio');
  const unidadeDoTurnover = (t?: Partial<Turnover>) => t?.escopo ?? escopoLeitor
    ?? (t?.unidade === 'colegio' || t?.unidade === 'universidade' ? t.unidade : undefined);

  const {
    treinamentos,
    experiencias,
    entrevistas,
    turnover,
    loading: loadingOps,
    addTreinamento,
    updateTreinamento,
    deleteTreinamento,
    importTreinamentos,
    addExperiencia,
    updateExperiencia,
    deleteExperiencia,
    importExperiencias,
    selecoes,
    importSelecoes,
    addSelecao,
    updateSelecao,
    removeSelecao,
    addEntrevista,
    updateEntrevista,
    deleteEntrevista,
    importEntrevistas,
    addTurnover,
    updateTurnover,
    deleteTurnover
  } = useOperationalModules(user, isolamento);

  // Coordenador = admin regional: o escopo dele é a REGIÃO da sede a que está vinculado.
  const isCoord = selectedRole === 'Coordenador';
  const userRegiao = regiaoDaSede(sedes, selectedSede);

  // A tela e o que ela abre vêm do endereço (lib/rotas.ts). O token muda a cada
  // navegação: clicar de novo no mesmo atalho reaplica o foco.
  const [rota, setRota] = useState(() => ({ ...lerRota(window.location.hash), token: Date.now() }));
  useEffect(() => {
    const seguirEndereco = () => setRota({ ...lerRota(window.location.hash), token: Date.now() });
    window.addEventListener('hashchange', seguirEndereco);
    return () => window.removeEventListener('hashchange', seguirEndereco);
  }, []);
  const activeTab = rota.aba;

  // Leitura SOB DEMANDA (16/10/2026): a coleção só é lida quando uma tela que
  // a usa é aberta — e fica ligada dali em diante (voltar à tela não relê).
  // Antes, todo login lia tudo: o Admin ~9 mil documentos por abertura, e a
  // Universidade passou a ter 10 mil candidatos. Só para o que NÃO segura a
  // tela de abertura (logs, candidatos, quadro de funcionários, organograma).
  const [abasVistas, setAbasVistas] = useState<Set<Aba>>(() => new Set([rota.aba]));
  useEffect(() => { setAbasVistas(v => (v.has(activeTab) ? v : new Set(v).add(activeTab))); }, [activeTab]);
  const viu = (...abas: Aba[]) => abas.some(a => abasVistas.has(a));

  // Log com unidade (fase 2 do isolamento): o Coordenador só lê a dele. O
  // Admin carimba a unidade da sede escolhida na tela, salvo quando a ação
  // conhece a do registro (entrevistas, consultas).
  // ⚠️ Só onde é usado (03/12/2026): Resumo do Dia, Admin (Auditoria) e o
  // histórico de uma vaga aberta. Antes abria ao entrar em Vagas, e a escuta
  // de 45 dias custava ~2,7 mil unidades de leitura por sessão, usada ou não.
  const [historicoDeVagaAberto, setHistoricoDeVagaAberto] = useState(false);
  const logsLigados = (isAdmin || isCoord) && (viu('selecoes', 'admin') || historicoDeVagaAberto);
  // O Resumo do Dia não pede os 45 dias quando há acumulado gravado (07/12/2026,
  // hooks/useRelatoAcumulado). Sem ele, cai no caminho antigo e liga o passado.
  const [relatoSemBase, setRelatoSemBase] = useState(false);
  const { logs, loading: carregandoLogs, carregandoHoje: carregandoLogsHoje, inicioHoje: inicioHojeLogs, erroPassado: erroLogs, logAction, alcance: alcanceLogs, corte: corteLogs, carregarAnteriores: carregarLogsAnteriores } = useLogs(user, logsLigados, userRegiao, {
    leitura: escopoLeitor,
    autor: escopoParaGravar(escopoLeitor, sedes || [], selectedSede),
    pronto: escopoPronto,
  }, viu('admin') || relatoSemBase ? true : historicoDeVagaAberto ? 'Vagas' : false);
  // Toda planilha baixada vai para a auditoria (EXPORTOU, sem nomes — só o
  // arquivo e as linhas; 04/12/2026). O ref pega o logAction da hora do clique.
  const logActionRef = useRef(logAction); logActionRef.current = logAction;
  useEffect(() => {
    if (!user?.email) { definirRegistroDeExportacao(null); return; }
    definirRegistroDeExportacao(({ modulo, arquivo, linhas }) =>
      logActionRef.current('EXPORTOU', modulo as any, `Baixou a planilha "${arquivo}", com ${linhas} linha(s).`));
    return () => definirRegistroDeExportacao(null);
  }, [user?.email]);
  // O relato do Resumo do Dia soma o ACUMULADO DO ANO: com o acumulado gravado
  // pelo job das 18h, só o log que ele não cobre; sem ele, o log do ano.
  // ⚠️ Espera a leitura LIGAR (auditoria de 03/12/2026): na 1ª visita ao
  // Resumo, `abasVistas` só ganha 'selecoes' num efeito depois deste render.
  // O dia vem da tela (seletor de dia do Resumo), por `aoMudarDia`.
  const [diaResumo, setDiaResumo] = useState(() => diaEmFortaleza(new Date().toISOString()));
  const relato = useRelatoAcumulado({
    ativo: activeTab === 'selecoes' && (isAdmin || isCoord) && logsLigados && escopoPronto,
    leitura: escopoLeitor,
    dia: diaResumo,
    inicioHoje: inicioHojeLogs,
    logs,
    carregandoHoje: carregandoLogsHoje,
    carregandoLogs,
    erroPassado: erroLogs,
    semBase: relatoSemBase,
    aoFaltarBase: () => setRelatoSemBase(true),
    carregarAnteriores: carregarLogsAnteriores,
  });
  // Objeto estável: o relato é refeito quando ele muda, não a cada render do App.
  const acumuladoDoRelato = useMemo(() => ({ dia: relato.dia, base: relato.base }), [relato.dia, relato.base]);
  // "Carregar registros anteriores" (Auditoria, histórico de vaga antiga).
  // Até onde os logs carregados vão (o botão "carregar anteriores" some no fim).
  const inicioDoAno = `${new Date().getFullYear()}-01-01`;
  const logsDesde = alcanceLogs === 'tudo' ? undefined : alcanceLogs === 'ano' && inicioDoAno < corteLogs ? inicioDoAno : corteLogs;
  const carregarTodosOsLogs = () => executeWithLoading('Carregando registros anteriores...', async () => { await carregarLogsAnteriores('tudo'); });
  // O RH da unidade vê e decide os pedidos do Orkestria dela (04/11/2026): quem
  // cuida dessas vagas é a Coordenação. O formulário público segue só com o Admin.
  const podeVerRequisicoes = isAdmin || ['Coordenador', 'Analista'].includes(meuCadastro?.role || '');
  const { requisicoes, updateRequisicao, aceitarPedidoExterno } = useRequisicoes(user, podeVerRequisicoes && escopoPronto, escopoLeitor);
  const requisicoesPendentes = requisicoes.filter(r => r.status === 'pendente').length;
  const { enfeites, setEnfeite, notificacoes, salvarNotificacoes } = useAppConfig(user);
  const enfeiteAtivo = (e: { id: string; padrao: boolean }) => enfeites[e.id] ?? e.padrao;
  const enfeiteLigado = (id: string) => { const e = ENFEITES.find(x => x.id === id); return e ? enfeiteAtivo(e) : false; };
  // Campanha ativa reskina o ACENTO do sistema inteiro (ver swiss.css):
  // Setembro Amarelo → dourado; Outubro Rosa → rosa-magenta. Uma por vez: se o
  // admin ligar as duas, vale a primeira de CAMPANHAS.
  const campanhaSetembro = enfeiteLigado('setembro-amarelo');
  const campanhaOutubro = enfeiteLigado('outubro-rosa');
  const campanha = CAMPANHAS.find(c => enfeiteLigado(c.id));
  useEffect(() => {
    const raiz = document.documentElement;
    if (campanha) raiz.setAttribute('data-campanha', campanha.id);
    else raiz.removeAttribute('data-campanha');
    // O favicon não enxerga o CSS da página (é um arquivo à parte), então
    // trocamos o arquivo pela variante da campanha.
    const icone = document.querySelector('link[rel="icon"]');
    if (icone) icone.setAttribute('href', campanha ? campanha.favicon : '/logo.svg');
  }, [campanha?.id]);

  // Módulo "Integração": era exclusivo da Universidade; agora o Colégio também
  // faz integração, então vale para todo usuário do app.
  //
  // Como passou a ser das duas unidades, a LISTA precisa ser escopada (abaixo,
  // `scopedIntegracoes`): sem isso, quem é do Colégio passaria a ver os
  // colaboradores da Universidade e vice-versa. Enquanto era uni-only, o gate
  // de acesso fazia esse papel sozinho.
  const usuarioEhUni = sedeEhUniversidade(sedes, selectedSede);
  const podeVerIntegracao = true;
  const { integracoes, addIntegracao, updateIntegracao, deleteIntegracao, importIntegracoes } = useIntegracoes(user, podeVerIntegracao, isolamento);
  const sedesUniversidade = useMemo(() => (sedes || []).filter(s => (s.regiao || '').toLowerCase() === REGIAO_UNIVERSIDADE), [sedes]);
  // Sedes oferecidas no formulário de Integração: as da unidade do usuário.
  // Antes eram fixas as da Universidade, o que deixaria o Colégio sem opção.
  const sedesIntegracao = useMemo(
    () => escoparSedesPorUnidade(sedes || [], selectedSede, isAdmin),
    [sedes, selectedSede, isAdmin]
  );

  // Integrações da unidade do usuário (admin e coordenador veem tudo o que o
  // escopo deles já permite).
  const scopedIntegracoes = useMemo(
    () => escoparListaPorUnidade(integracoes, i => i.sede, sedes || [], selectedSede, isAdmin),
    [integracoes, sedes, selectedSede, isAdmin]
  );

  const irPara = (aba: Aba, params: ParametrosDaRota = {}) => {
    const destino = linkPara(aba, params);
    // Mesmo endereço não dispara hashchange: reaplica o foco na mão.
    if (window.location.hash === destino) setRota({ ...lerRota(destino), token: Date.now() });
    else window.location.hash = destino;
  };
  const setActiveTab = (aba: Aba) => irPara(aba);
  // Vaga a destacar no Quadro (#/vagas?vaga=124), seleção a abrir
  // (#/selecoes?selecao=…) e dia do Resumo (#/resumo-do-dia?dia=2026-10-08).
  const vagaFocus = activeTab === 'vagas' && rota.params.vaga ? { codigo: rota.params.vaga, token: rota.token, concluir: rota.params.concluir === '1' } : null;
  const focoSelecao = activeTab === 'selecoesLista' && rota.params.selecao ? { id: rota.params.selecao, token: rota.token } : null;
  const focoDia = activeTab === 'selecoes' && rota.params.dia ? { dia: rota.params.dia, token: rota.token } : null;
  const focoPessoa = activeTab === 'experiencias' && rota.params.pessoa ? { pessoa: rota.params.pessoa, token: rota.token } : null;
  const focoNovaSelecao = activeTab === 'selecoesLista' && rota.params.novaSelecao ? { vagaId: rota.params.novaSelecao, token: rota.token } : null;
  // Menu em gaveta abaixo de `lg`. Antes a sidebar virava uma fita horizontal de
  // colunas: 1408px de conteúdo num celular de 375px, com 8 dos 12 itens fora da
  // tela e o "Sair" com 0×0. Na gaveta cabe a lista inteira, com rótulo e nome
  // do grupo — os mesmos que o desktop mostra.
  const [menuAberto, setMenuAberto] = useState(false);
  const scopedUserSede = isViewer ? '' : selectedSede;
  const canManageModules = !isViewer;

  // Isolamento por UNIDADE (Colégio × Universidade) — lógica centralizada e testada
  // em utils/unidade.ts. Todo o sistema (Home, Dashboard, Quadro) consome ESTA lista,
  // então ninguém de fora vê — nem soma no SLA — as vagas da outra unidade.
  const ehAdminPleno = selectedRole === 'Administrador';
  const scopedVagas = useMemo(
    () => escoparVagasPorUnidade(vagas, sedes, selectedSede, ehAdminPleno),
    [vagas, sedes, selectedSede, ehAdminPleno]
  );

  // Sedes oferecidas nos filtros/forms das seções (Colégio não lista Universidade e vice-versa).
  const scopedSedes = useMemo(
    () => escoparSedesPorUnidade(sedes || [], selectedSede, ehAdminPleno),
    [sedes, selectedSede, ehAdminPleno]
  );

  // Treinamentos também são escopados por unidade (a Universidade agora tem os
  // seus): compara a REGIÃO da unidade do treino com a do usuário. Unidade
  // desconhecida/vazia conta como Colégio (não some registro antigo).
  const scopedTreinamentos = useMemo(
    () => escoparListaPorUnidade(treinamentos, t => t.unidade, sedes, selectedSede, ehAdminPleno),
    [treinamentos, sedes, selectedSede, ehAdminPleno]
  );

  // Experiências idem (a Universidade tem o acompanhamento próprio, por campus).
  const scopedExperiencias = useMemo(
    () => escoparListaPorUnidade(experiencias, e => e.sede, sedes, selectedSede, ehAdminPleno),
    [experiencias, sedes, selectedSede, ehAdminPleno]
  );

  // Entrevistas de desligamento idem — contêm dado pessoal e alimentam o "clima
  // organizacional" da Home e do Dashboard. Sem isto, o usuário via as saídas da
  // outra unidade ao escolher "Todas as sedes" (e o Coordenador via por padrão).
  const scopedEntrevistas = useMemo(
    () => escoparListaPorUnidade(entrevistas, e => e.unidade, sedes, selectedSede, ehAdminPleno),
    [entrevistas, sedes, selectedSede, ehAdminPleno]
  );

  // Eventos de seleção: escopados pela SEDE do evento, como as experiências.
  // Sem isto, o "Funil de Seleção" dos Indicadores somava as convocações das
  // duas unidades num número só — indicador do Colégio e da Universidade não se
  // misturam.
  const scopedSelecoes = useMemo(
    () => escoparListaPorUnidade(selecoes, s => s.sede, sedes, selectedSede, ehAdminPleno),
    [selecoes, sedes, selectedSede, ehAdminPleno]
  );

  const { atividades, adicionarAtividade, atualizarAtividade, removerAtividade } = useAtividades(user, isolamento);
  // Candidatos: só para quem a regra deixa ler (RH sem Visualizador).
  // Ao vivo só os últimos 60 dias (19/10/2026); o resto, sob demanda — ver hooks/useCandidatos.ts.
  // ⚠️ Sem 'dashboard' (03/12/2026): os Indicadores não usam a lista ao vivo
  // e abri-la custava ~1–1,5 mil unidades de leitura por sessão. O Excel do
  // mês lê os candidatos à parte (lerCandidatosDasSelecoes).
  const candidatosLigados = canManageModules && escopoPronto && viu('vagas', 'selecoes', 'selecoesLista');
  const {
    candidatos, gravarCandidato, removerCandidato, garantirSelecoes, garantirAno, daSelecao, candidatoAtual,
    busca: buscaCandidatos, corte: corteCandidatos,
  } = useCandidatos(user, candidatosLigados, escopoLeitor);
  const garantirCandidatos = (lista: Selecao[]) => { garantirSelecoes(lista).catch(e => console.warn('Candidatos das seleções:', e)); };
  const carregarCandidatosDosAnos = async (anos: number[] | 'tudo') => {
    if (anos === 'tudo') return garantirAno('tudo');
    for (const ano of anos) await garantirAno(ano);
  };
  // O Kanban mostra os candidatos das seleções ligadas às vagas em andamento —
  // a vaga aberta há 3 meses tem seleção de antes da janela ao vivo.
  const selecoesDasVagasAbertas = useMemo(() => {
    const abertas = scopedVagas.filter(v => !encerrada(v.status));
    return abertas.length ? scopedSelecoes.filter(s => abertas.some(v => atendeVaga(s, v))) : [];
  }, [scopedVagas, scopedSelecoes]);
  useEffect(() => {
    if (candidatosLigados && activeTab === 'vagas' && selecoesDasVagasAbertas.length) garantirCandidatos(selecoesDasVagasAbertas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatosLigados, activeTab, selecoesDasVagasAbertas]);
  // Todo candidato gravado leva o `escopo` da seleção dele (regra do banco).
  // ⚠️ Só na CRIAÇÃO (ou em registro antigo ainda sem o campo): recalcular a
  // cada edição do Administrador jogava para o Colégio o candidato da
  // Universidade cuja sede estivesse fora do catálogo (revisão de 14/10/2026).
  // O upsert é merge, então omitir o campo mantém o que o banco já tem.
  // `selecao`: quem acabou de criá-la passa direto — ela ainda não está em
  // `selecoes`, e sem a sede o candidato do Administrador ia para o Colégio
  // mesmo sendo da Universidade (auditoria de 27/10/2026).
  const gravarCandidatoNaUnidade = (id: string, campos: Partial<Candidato>, selecao?: Pick<Selecao, 'sede' | 'escopo'>) => {
    // Da lista VIVA (e não do `candidatos` deste render): o registro antigo
    // pode ter acabado de chegar por `daSelecao`, antes de a tela redesenhar.
    const atual = candidatoAtual(id);
    if (atual?.escopo) return gravarCandidato(id, campos);
    const sel = selecao ?? selecoes.find(s => s.id === (campos.selecaoId ?? atual?.selecaoId));
    return gravarCandidato(id, { ...campos, escopo: escopoDaSelecao(sel) });
  };
  // "Meu dia" é do Colégio (o Resumo do Dia não existe para a Universidade), e
  // a regra do banco só entrega o diário a ele.
  // Banco de candidatos (16/10/2026): "Nunca mais chamar" da unidade. Qualquer
  // editor marca; só Coordenador e Administrador (pelo CADASTRO) desfazem.
  const { marcas: marcasNaoChamar, marcar: marcarNaoChamar, desfazer: desfazerNaoChamar } =
    useNaoChamar(user, escopoLeitor, candidatosLigados);
  const podeDesfazerNaoChamar = meuCadastro?.role === 'Administrador' || meuCadastro?.role === 'Coordenador' || (!isFirebaseEnabled && (isAdmin || isCoord));
  const { diarios, salvarMeuDia } = useDiario(user, escopoPronto && escopoLeitor !== 'universidade',
    { leitura: escopoLeitor, propria: meuCadastro?.unidade || 'colegio' });
  const meuLog = useMeuLog(user);
  const { tarefas: tarefasDiario, criarTarefa, ajustarTarefa, apagarTarefa } = useTarefasDiario(user);

  // Atividade segue o MESMO escopo por unidade das seleções: aparecem na mesma
  // tela e no mesmo e-mail, e uma escapando do recorte mostraria a Universidade
  // para quem só responde pelo Colégio.
  const scopedAtividades = useMemo(
    () => escoparListaPorUnidade(atividades, a => a.sede, sedes, selectedSede, ehAdminPleno),
    [atividades, sedes, selectedSede, ehAdminPleno]
  );

  // Turnover é o único módulo cujo registro NÃO tem sede — o escopo sai do campo
  // `unidade` do próprio lançamento. Registro sem unidade é legado consolidado
  // (as duas juntas): só o Administrador pleno o vê, porque exibi-lo para uma
  // unidade seria mostrar o número da outra somado junto.
  const scopedTurnover = useMemo(() => {
    if (ehAdminPleno) return turnover;
    const minha = usuarioEhUni ? 'universidade' : 'colegio';
    return turnover.filter(t => t.unidade === minha);
  }, [turnover, ehAdminPleno, usuarioEhUni]);

  // Módulo "Consultas": nasceu para o COLÉGIO. O registro tem só os cinco campos
  // do pedido — sem sede —, então não há como escopar a LISTA por unidade: o
  // isolamento é o gate de acesso, e a Universidade simplesmente não tem a aba
  // (nem os dados, que só entram por aqui). Administrador pleno vê, como em tudo.
  const podeVerConsultas = ehAdminPleno || !usuarioEhUni;
  const { consultas, addConsulta, updateConsulta, deleteConsulta } = useConsultas(user, podeVerConsultas);

  // Seleções: o dia de seleção nas colunas das abas QUANTI da planilha do RH.
  // Substituiu a Agenda beta — as abas de seleção JÁ são a agenda deles, e uma
  // segunda linguagem para o mesmo trabalho era custo sem ganho. Não tem coleção
  // própria além de `selecoes`: o resto do dia vem das listas JÁ ESCOPADAS por
  // unidade, então o isolamento Colégio × Universidade vem de graça.
  // Liberado para a Universidade em 29/09/2026: `scopedSelecoes` já filtra por
  // unidade, e cada candidato só aparece se a seleção dele estiver na lista.
  const podeVerSelecoes = true;
  // O Resumo do Dia ("Meu dia" → e-mail das 18h) continua só do Colégio.
  const podeVerResumoDia = podeVerConsultas;

  // Organograma: cadastro de pessoas + desenho a partir do nível do cargo.
  // A coleção `funcionarios` já existia (base dos aniversários) e nunca teve
  // tela de cadastro — é esta. Escopo por unidade como os demais: a lista vai
  // filtrada por sede, então ninguém enxerga o quadro da outra unidade.
  const { funcionarios, addFuncionario, updateFuncionario, deleteFuncionario } = useFuncionarios(user, isolamento, viu('organograma'));
  const scopedFuncionarios = useMemo(
    () => escoparListaPorUnidade(funcionarios, f => f.sede, sedes || [], selectedSede, isAdmin),
    [funcionarios, sedes, selectedSede, isAdmin]
  );

  // Nós do organograma: coleção própria, desenho montado à mão. O quadro de
  // funcionários NÃO define a estrutura — só sugere nomes ao escolher o cargo.
  const { nos: nosOrganograma, adicionarNo, atualizarNo, removerNo } = useOrganograma(user, isolamento, viu('organograma'));

  const wrappedAdicionarNo = (dados: any) =>
    executeWithLoading('Adicionando ao organograma...', async () => {
      await adicionarNo(dados);
      await logAction('CRIOU', 'Organograma', `"${dados.nome}"${dados.cargo ? ` (${dados.cargo})` : ''} entrou no organograma.`, { escopo: unidadeDe(dados) });
    });

  const wrappedAdicionarAtividade = (dados: any) =>
    executeWithLoading('Registrando atividade...', async () => {
      await adicionarAtividade(dados);
      // O detalhe vai junto: o resumo diário por pessoa é montado a partir do
      // log, e sem ele o "120 kits; faltam 30" só existiria na tela.
      await logAction('CRIOU', 'Resumo do Dia', `Atividade "${dados.titulo}" registrada em ${dados.data}${dados.detalhe ? ` — ${dados.detalhe}` : ''}.`,
        { ref: { titulo: dados.titulo, detalhe: dados.detalhe }, escopo: unidadeDe(dados) });
    });
  const wrappedAtualizarAtividade = (id: string, campos: any) =>
    executeWithLoading('Salvando atividade...', async () => {
      const alvo = atividades.find(a => a.id === id);
      await atualizarAtividade(id, campos);
      await logAction('ALTEROU', 'Resumo do Dia', `Atividade "${campos.titulo}" editada.`, { escopo: unidadeDe(alvo) });
    });
  const wrappedRemoverAtividade = (id: string) =>
    executeWithLoading('Removendo atividade...', async () => {
      const alvo = atividades.find(a => a.id === id);
      await removerAtividade(id);
      await logAction('EXCLUIU', 'Resumo do Dia', `Atividade "${alvo?.titulo || id}" removida${alvo?.data ? ` de ${alvo.data}` : ''}.`, { escopo: unidadeDe(alvo) });
    });
  const wrappedAtualizarNo = (id: string, campos: any) =>
    executeWithLoading('Salvando organograma...', async () => {
      const alvo = nosOrganograma.find(n => n.id === id);
      await atualizarNo(id, campos);
      await logAction('ALTEROU', 'Organograma', `"${alvo?.nome || id}" atualizado no organograma.`, { escopo: unidadeDe(alvo) });
    });
  const wrappedRemoverNo = (id: string) =>
    executeWithLoading('Removendo do organograma...', async () => {
      const alvo = nosOrganograma.find(n => n.id === id);
      await removerNo(id);
      await logAction('EXCLUIU', 'Organograma', `"${alvo?.nome || id}" saiu do organograma.`, { escopo: unidadeDe(alvo) });
    });

  // Agendar/confirmar seleção, com auditoria como nos demais módulos.
  const wrappedConfirmarSelecao = (id: string, campos: any) =>
    executeWithLoading("Confirmando presença...", async () => {
      const alvo = selecoes.find(s => s.id === id);
      await updateSelecao(id, campos);
      await logAction('ALTEROU', 'Seleções', `Presença confirmada na seleção de ${alvo?.cargo || id} (${alvo?.data}): ${campos.compareceram} de ${alvo?.convocados} compareceram.`,
        { ref: { cargo: alvo?.cargo, sede: alvo?.sede, data: alvo?.data, convocados: alvo?.convocados, compareceram: campos.compareceram }, escopo: unidadeDe(alvo) });
    });

  // Candidatos do dia de seleção. Os números do dia (convocados,
  // compareceram…) SAEM DA LISTA e são regravados na seleção a cada mudança —
  // assim tabela, dashboard e e-mail das 18h, que leem `selecoes`, seguem sem
  // saber que existe candidato. ⚠️ O log leva cargo, data e o ID do
  // candidato, nunca o nome: log é imutável, e nome de candidato não pode
  // ficar para sempre num lugar de onde não se apaga.
  // Só recalcula dia cujos números SÃO da lista: o que já é (`numerosPelaLista`)
  // ou o que ainda não tinha candidato nenhum — o primeiro lançado pelo sistema
  // liga a chave. Dia importado com nomes só para consulta fica como está.
  // Unidade do log de candidato = a do candidato/seleção, não a sede da tela:
  // o Admin com uma sede do Colégio escolhida mexendo na Universidade gravava
  // o log no Colégio (revisão de segurança de 14/10/2026).
  // Ver utils/unidade.ts › escopoPelaSelecao (a unidade gravada vence a sede).
  const escopoDaSelecao = (selecao?: Pick<Selecao, 'sede' | 'escopo'>) => escopoPelaSelecao(escopoLeitor, sedes || [], selecao);
  const escopoDoCandidato = (c: Candidato) => c.escopo ?? escopoDaSelecao(selecoes.find(s => s.id === c.selecaoId));
  // ⚠️ `jaTinha` e a lista vêm de `daSelecao` (a lista COMPLETA da seleção),
  // nunca do `candidatos` da tela: desde 19/10/2026 a seleção de antes dos 60
  // dias pode não estar carregada, e recalcular com a lista vazia apagaria
  // os números do dia (leitura por partes — hooks/useCandidatos.ts).
  const recalcularSelecao = async (selecao: Selecao, lista: Pick<Candidato, 'resultado' | 'contratado' | 'motivo' | 'motivoNaoContratado'>[], jaTinha: boolean) => {
    // `pelaLista`: o objeto `selecao` da tela pode ser de antes da 1ª gravação
    // ligar a marca, e o 2º lançamento sairia aqui sem recalcular.
    const numeros = recalculoDaSelecao(selecao, lista, jaTinha, pelaLista.current.has(selecao.id));
    if (!numeros) return;
    await updateSelecao(selecao.id, { ...numeros, numerosPelaLista: true });
    pelaLista.current.add(selecao.id);
  };

  // ⚠️ Lançamentos em sequência na mesma seleção (auditoria de 27/10/2026: dois
  // "ausente" a 29 ms um do outro deixaram a seleção com 1 ausente e agendada).
  // Cada seleção grava numa fila, e o recálculo usa a lista com o que esta aba
  // acabou de gravar por cima — a escuta ainda não trouxe.
  const recentes = useRef(new Map<string, GravacaoRecente<Candidato>>());
  const pelaLista = useRef(new Set<string>());
  const filas = useRef(new Map<string, Promise<unknown>>());
  // Todo caminho que grava candidato e recalcula entra na fila da(s) seleção(ões):
  // remover logo depois de lançar um resultado também deixava a conta velha.
  const naFila = <T,>(selecaoIds: string | string[], tarefa: () => Promise<T>): Promise<T> => {
    const ids = [...new Set(Array.isArray(selecaoIds) ? selecaoIds : [selecaoIds])];
    const vez = Promise.all(ids.map(id => (filas.current.get(id) || Promise.resolve()).catch(() => {}))).then(tarefa);
    ids.forEach(id => filas.current.set(id, vez));
    return vez;
  };
  const lembrar = (selecaoId: string, id: string, campos: Partial<Candidato> | null) =>
    recentes.current.set(id, { selecaoId, campos, quando: Date.now() });
  const listaDaSelecao = async (selecao: Selecao) =>
    comGravacoesRecentes(await daSelecao(selecao), recentes.current, selecao.id, Date.now());

  // Sem a tela de carregamento global: lançar o resultado de 20 candidatos é
  // 20 trocas de campo, e a tela piscaria a cada uma. Erro ainda avisa.
  type DadosCandidato = Pick<Candidato, 'nome' | 'resultado' | 'contratado' | 'motivo' | 'motivoNaoContratado' | 'observacao' | 'contatos' | 'remarcadoPara'>;
  const wrappedSalvarCandidato = async (selecao: Selecao, dados: DadosCandidato, id?: string) => {
    await naFila(selecao.id, () => salvarCandidatoAgora(selecao, dados, id));
  };
  /** `false` = não gravou (o aviso já saiu). */
  const salvarCandidatoAgora = async (selecao: Selecao, dados: DadosCandidato, id?: string): Promise<boolean> => {
    let antes: Candidato | undefined;
    try {
      const atuais = await listaDaSelecao(selecao);
      antes = id ? atuais.find(c => c.id === id) : undefined;
      const candidatoId = id || `cand_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await gravarCandidatoNaUnidade(candidatoId, { ...dados, selecaoId: selecao.id, data: selecao.data }, selecao);
      lembrar(selecao.id, candidatoId, dados);
      const outros = atuais.filter(c => c.id !== candidatoId);
      await recalcularSelecao(selecao, [...outros, dados], atuais.length > 0);
      await logAction(id ? 'ALTEROU' : 'CRIOU', 'Candidatos',
        `${id ? 'Candidato atualizado' : 'Candidato registrado'} na seleção de ${selecao.cargo} (${selecao.data}).`,
        { ref: { cargo: selecao.cargo, data: selecao.data, candidato: candidatoId }, escopo: escopoDaSelecao(selecao) });
    } catch (err: any) {
      notify(`Erro ao salvar o candidato: ${err?.message || err}`, 'error');
      return false;
    }
    // Saiu de "Remarcado" (11/12/2026): a convocação do dia novo NÃO é apagada
    // sozinha — pode já ter resultado lá. Só avisa onde ela continua.
    if (antes && foiRemarcado(antes.resultado) && !foiRemarcado(dados.resultado) && antes.remarcadoPara) {
      notify(`${dados.nome} continua convocado(a) em ${antes.remarcadoPara}. Se não vem mais, remova lá.`, 'warning');
    }
    // Contratado na seleção → sugere como aprovado da vaga ligada (só sugere:
    // quem confirma é o RH, e concluir a vaga continua no Quadro).
    if (dados.contratado === 'sim' && antes?.contratado !== 'sim') {
      const vaga = vagas.find(v => atendeVaga(selecao, v) && !v.aprovado && !encerrada(v.status));
      if (vaga) {
        // "Registrar e concluir" (21/10/2026): só registrar o aprovado deixava a
        // vaga em Documentação, e o RH entendia que tinha fechado. Agora o nome
        // vai para a vaga e o Concluir já abre — quem ainda não quer fechar
        // cancela lá, e o nome fica registrado.
        askConfirmation('Registrar e concluir a vaga?',
          `${dados.nome} foi marcado(a) como contratado(a). Registrar como aprovado(a) da vaga #${vaga.codigo} (${vaga.vaga}) e abrir a conclusão? Lá você confere as datas; se ainda não for hora de fechar, cancele — o nome fica registrado.`,
          async () => {
            await wrappedUpdateVaga(vaga.id, { aprovado: dados.nome });
            irPara('vagas', { vaga: String(vaga.codigo), concluir: '1' });
          },
          'Registrar e concluir');
      }
    }
    return true;
  };

  /**
   * As linhas da lista de nomes → os candidatos a gravar. "Maria – (85) 9…"
   * colado junto: o telefone vira campo (Banco de candidatos, 16/10/2026) —
   * é o que separa homônimos no histórico, e entra sem custar campo a mais.
   */
  // A montagem mora em utils/bancoCandidatos.ts › novosConvocados (testada);
  // `extras`: o que a remarcação leva junto do nome (11/12/2026).
  const convocadosDe = novosConvocados;
  type ExtrasDaRemarcacao = ReturnType<typeof extrasDaRemarcacao>;

  /** Vários nomes de uma vez — a convocação costuma ser de 10, 20 pessoas. */
  const wrappedRegistrarCandidatos = async (selecao: Selecao, nomes: string[]) => {
    // ⚠️ Antes de gravar: a regra do banco recusa nome com mais de 150 letras, e
    // a recusa no meio gravava parte da lista e a tela limpava o resto. Lança o
    // erro para quem chamou manter os nomes na tela (auditoria de 27/10/2026).
    const longo = convocadosDe(nomes).find(c => c.nome.length > 150);
    if (longo) {
      const msg = `Um nome passa de 150 letras ("${longo.nome.slice(0, 40)}…"). Confira se não juntou duas pessoas na mesma linha.`;
      notify(msg, 'error');
      throw new Error(msg);
    }
    return naFila(selecao.id, () => executeWithLoading(`Registrando ${nomes.length} candidato(s)...`, () => registrarCandidatosAgora(selecao, nomes)));
  };
  /** O registro em si, sem fila nem tela de carregamento — lança o erro (a remarcação precisa saber se gravou). */
  const registrarCandidatosAgora = async (selecao: Selecao, nomes: string[], extras?: ExtrasDaRemarcacao) => {
    const atuais = await listaDaSelecao(selecao);
    const novos = convocadosDe(nomes, extras);
    for (const c of novos) { await gravarCandidatoNaUnidade(c.id, { ...c, selecaoId: selecao.id, data: selecao.data }, selecao); lembrar(selecao.id, c.id, c); }
    await recalcularSelecao(selecao, [...atuais, ...novos], atuais.length > 0);
    for (const c of novos) {
      await logAction('CRIOU', 'Candidatos', `Candidato registrado na seleção de ${selecao.cargo} (${selecao.data}).`,
        { ref: { cargo: selecao.cargo, data: selecao.data, candidato: c.id }, escopo: escopoDaSelecao(selecao) });
    }
  };

  /**
   * Excluir uma seleção AGENDADA (pedido da Coordenação, 08/10/2026). Só
   * Administrador e Coordenador veem o botão; realizada não se exclui por aqui,
   * porque já entrou nos números dos Indicadores. Os nomes convocados para ela
   * saem junto — sem a seleção, ficariam soltos no banco.
   */
  const excluirSelecao = async (selecao: Selecao) => {
    let nomes: Candidato[];
    try { nomes = await daSelecao(selecao); }
    catch (err: any) { notify(`Erro ao ler os candidatos da seleção: ${err?.message || err}`, 'error'); return; }
    askConfirmation(
      'Excluir seleção agendada',
      `Excluir a seleção de ${selecao.cargo} em ${selecao.sede}, marcada para ${selecao.data}?` +
        (nomes.length ? ` Os ${nomes.length} nome(s) convocados para ela também saem.` : '') +
        ' Não dá para desfazer.',
      () => executeWithLoading('Excluindo a seleção...', async () => {
        for (const c of nomes) await removerCandidato(c.id);
        await removeSelecao(selecao.id);
        await logAction('EXCLUIU', 'Seleções', `Seleção agendada excluída: ${selecao.cargo} em ${selecao.sede}, ${selecao.data} — ${selecao.convocados} convocado(s).`,
          { ref: { cargo: selecao.cargo, sede: selecao.sede, data: selecao.data, convocados: selecao.convocados }, escopo: unidadeDe(selecao) });
      })
    );
  };

  /**
   * Criar uma seleção — o caminho ÚNICO (09/10/2026) do formulário de seleção,
   * aberto de Seleções, do Resumo do Dia e do Kanban. Grava a seleção com os
   * números das vagas ligadas e, se vieram nomes, registra cada um como
   * convocado (aí os números do dia passam a sair da lista).
   */
  const criarSelecao = async (campos: Omit<Selecao, 'id'>, nomes: string[] = []) => {
    // ⚠️ Antes de criar, e lançando o erro para o formulário (que fica aberto,
    // com os nomes): a regra do banco recusa nome com mais de 150 letras, e a
    // recusa no meio deixava a seleção criada sem parte dos nomes, calada
    // (auditoria de 27/10/2026).
    const longo = convocadosDe(nomes).find(c => c.nome.length > 150);
    if (longo) throw new Error(`Um nome passa de 150 letras ("${longo.nome.slice(0, 40)}…"). Confira se não juntou duas pessoas na mesma linha.`);
    return executeWithLoading(nomes.length ? `Criando a seleção com ${nomes.length} nome(s)...` : 'Criando a seleção...', async () => {
      await criarSelecaoAgora(campos, nomes);
    });
  };
  /** A criação em si, sem tela de carregamento — lança o erro; devolve o id (undefined = o banco recusou). */
  const criarSelecaoAgora = async (campos: Omit<Selecao, 'id'>, nomes: string[], extras?: ExtrasDaRemarcacao) => {
    const vagaIds = campos.vagaIds || [];
    const selecao = {
      ...campos,
      vagaCodigos: vagaIds.map(id => Number(vagas.find(v => v.id === id)?.codigo)).filter(n => Number.isFinite(n)),
      // Com nomes, os números são da lista desde o início: se um nome falhar
      // abaixo, lançar os resultados depois ainda recalcula a seleção.
      ...(nomes.length ? { numerosPelaLista: true } : {}),
    };
    const id = await addSelecao(selecao);
    // Log no módulo PRÓPRIO, e não 'Vagas': o resumo diário conta alterações de
    // vaga numa linha só, e a seleção ali dentro sumiria na contagem.
    const ref = { cargo: selecao.cargo, sede: selecao.sede, data: selecao.data, convocados: selecao.convocados };
    await logAction('CRIOU', 'Seleções', campos.status === 'realizado'
      ? nomes.length
        ? `Seleção já realizada lançada: ${selecao.cargo} em ${selecao.sede}, ${selecao.data} — ${nomes.length} nome(s); os resultados vão pela lista.`
        : `Seleção já realizada lançada: ${selecao.cargo} em ${selecao.sede}, ${selecao.data} — ${selecao.compareceram} de ${selecao.convocados} compareceram.`
      : `Seleção agendada: ${selecao.cargo} em ${selecao.sede}, ${selecao.data} — ${selecao.convocados} convocado(s)${selecao.vagaCodigos.length ? ` (vaga ${selecao.vagaCodigos.map(c => '#' + c).join(', ')})` : ''}.`,
      { ref: campos.status === 'realizado' ? { ...ref, compareceram: selecao.compareceram, tipo: 'lancamento' } : ref, escopo: unidadeDe(selecao) });
    if (!id || !nomes.length) return id;
    const novos = convocadosDe(nomes, extras);
    // Por id: com dois nomes iguais, filtrar pelo nome tirava da conta o que gravou.
    const falharam = new Set<string>();
    for (const c of novos) {
      try { await gravarCandidatoNaUnidade(c.id, { ...c, selecaoId: id, data: selecao.data }, selecao); lembrar(id, c.id, c); }
      catch { falharam.add(c.id); }
    }
    const gravados = novos.filter(c => !falharam.has(c.id));
    // Nenhum gravou: recalcular com a lista vazia faria dela "realizada com 0".
    if (gravados.length) await recalcularSelecao({ ...selecao, id } as Selecao, gravados, false);
    // Uma linha por candidato, como no registro pela lista: senão os nomes
    // lançados ao criar não entravam em "Registrou N candidatos" (27/10/2026).
    for (const c of gravados) {
      await logAction('CRIOU', 'Candidatos', `Candidato registrado na seleção de ${selecao.cargo} (${selecao.data}).`,
        { ref: { cargo: selecao.cargo, data: selecao.data, candidato: c.id }, escopo: unidadeDe(selecao) });
    }
    if (falharam.size) throw new Error(`a seleção foi criada, mas ${falharam.size} nome(s) não foram gravados: ${novos.filter(c => falharam.has(c.id)).map(c => c.nome).join(', ')}. Lance-os na lista de candidatos da seleção.`);
    return id;
  };

  /**
   * Remarcar (pedido do RH, 11/12/2026 — ver utils/remarcacao.ts): leva a
   * pessoa para a seleção da mesma vaga no dia novo, ou cria essa seleção; só
   * DEPOIS marca a original como "Remarcado para dd/mm". Nessa ordem, uma
   * falha no meio deixa a original como estava, e a nova tentativa não
   * duplica a pessoa no dia novo (`jaConvocadaNoDestino`).
   * ⚠️ Fila por DIA NOVO e `criadasNaRemarcacao`: duas remarcações seguidas
   * para um dia sem seleção criavam duas — a 2ª lia `selecoes` do render,
   * antes de a escuta trazer a 1ª (auditoria de 11/12/2026).
   */
  const criadasNaRemarcacao = useRef<Selecao[]>([]);
  useEffect(() => { criadasNaRemarcacao.current = aindaNaoVistas(criadasNaRemarcacao.current, selecoes); }, [selecoes]);
  const wrappedRemarcarCandidato = (selecao: Selecao, candidato: Candidato, dados: DadosCandidato) =>
    executeWithLoading('Remarcando...', () => naFila(`remarcar_${dados.remarcadoPara}`, async () => {
      const novaData = dados.remarcadoPara || '';
      const extras = extrasDaRemarcacao(candidato);
      const destino = selecaoDestino(selecoesConhecidas(selecoes, criadasNaRemarcacao.current), selecao, novaData);
      let conferir = ''; // toast é um só: o aviso do homônimo vai junto do sucesso
      if (destino) {
        // Recusa e homônimo decidem ANTES de gravar qualquer coisa.
        const parar = await naFila(destino.id, async () => {
          const lista = await listaDaSelecao(destino);
          const recusa = recusaDoDestino(destino, lista);
          if (recusa) { notify(recusa, 'error'); return true; }
          const ja = jaConvocadaNoDestino(lista, candidato);
          const aviso = `Já existe ${candidato.nome} em ${novaData.slice(0, 5)}; não incluí de novo. Confira se é a mesma pessoa.`;
          if (ja === 'duvida') { notify(`${aviso} Esta linha continua como estava.`, 'warning'); return true; }
          if (ja === 'nome') conferir = aviso;
          if (ja === 'nao') await registrarCandidatosAgora(destino, [candidato.nome], extras);
          return false;
        });
        if (parar) return;
      } else {
        const campos = novaSelecaoDaRemarcacao(selecao, novaData);
        const id = await criarSelecaoAgora(campos, [candidato.nome], extras);
        if (!id) throw new Error(`não deu para criar a seleção de ${novaData}; ${candidato.nome} continua como estava.`);
        criadasNaRemarcacao.current.push({ ...campos, id, numerosPelaLista: true });
      }
      if (!(await naFila(selecao.id, () => salvarCandidatoAgora(selecao, dados, candidato.id)))) {
        notify(`${candidato.nome} já entrou em ${novaData}, mas esta linha não foi marcada. Escolha "Remarcado" de novo: lá ela não entra duas vezes.`, 'warning');
        return;
      }
      await logAction('ALTEROU', 'Candidatos',
        `Candidato remarcado da seleção de ${selecao.cargo} (${selecao.data}) para ${novaData}${destino ? '' : ', em seleção criada para o dia'}.`,
        { ref: { cargo: selecao.cargo, data: selecao.data, candidato: candidato.id, para: novaData }, escopo: escopoDaSelecao(selecao) });
      notify(`${candidato.nome} remarcado(a) para ${novaData}${destino ? '' : ' — a seleção do dia foi criada'}.${conferir ? ' ' + conferir : ''}`, conferir ? 'warning' : 'success');
    }));

  /**
   * Os modais do Kanban (Entrevista → Testes → Documentação) mudam vários
   * candidatos de uma vez: presença, resultado do teste, etapa e vaga. Grava
   * todos, refaz os números de cada seleção tocada e deixa UMA linha no log.
   */
  const atualizarCandidatos = (pedidas: { candidato: Candidato; campos: Partial<Candidato> }[], resumo: string) => {
    // Saiu de "Não contratado" por aqui (o Concluir da vaga marca "Contratado"):
    // o motivo vai junto, como na tela — senão voltava já escolhido (auditoria de 03/12/2026).
    // Trocou o resultado por aqui: motivo e contatos seguem a regra da tabela (07/12/2026).
    const alteracoes = pedidas
      .map(a => ({ ...a, campos: limparAoTrocarResultado(a.campos) }))
      .map(a => (a.campos.contratado !== undefined && !naoContratadoDeFato({ resultado: a.candidato.resultado, ...a.campos } as Candidato)
        ? { ...a, campos: { ...a.campos, motivoNaoContratado: '' } } : a));
    return naFila(alteracoes.map(a => a.candidato.selecaoId), () => executeWithLoading('Atualizando os candidatos...', async () => {
      // As listas completas ANTES de gravar (a seleção antiga pode não estar na tela).
      const tocadas = [...new Set(alteracoes.map(a => a.candidato.selecaoId))]
        .map(id => selecoes.find(s => s.id === id)).filter((s): s is Selecao => !!s);
      const listas = new Map<string, Candidato[]>();
      for (const selecao of tocadas) listas.set(selecao.id, await listaDaSelecao(selecao));
      for (const { candidato, campos } of alteracoes) { await gravarCandidatoNaUnidade(candidato.id, campos); lembrar(candidato.selecaoId, candidato.id, campos); }
      for (const selecao of tocadas) {
        const atuais = listas.get(selecao.id) || [];
        const lista = atuais.map(c => {
          const mudou = alteracoes.find(a => a.candidato.id === c.id);
          return mudou ? { ...c, ...mudou.campos } : c;
        });
        await recalcularSelecao(selecao, lista, atuais.length > 0);
      }
      // `quantos`: o Resumo do Dia e o e-mail contam os candidatos desta linha.
      if (alteracoes.length) await logAction('ALTEROU', 'Candidatos', resumo, { ref: { quantos: alteracoes.length }, escopo: escopoDoCandidato(alteracoes[0].candidato) });
    }));
  };

  const wrappedRemoverCandidato = (selecao: Selecao, id: string) =>
    naFila(selecao.id, () => executeWithLoading('Removendo candidato...', async () => {
      const atuais = await listaDaSelecao(selecao);
      await removerCandidato(id);
      lembrar(selecao.id, id, null);
      await recalcularSelecao(selecao, atuais.filter(c => c.id !== id), atuais.length > 0);
      await logAction('EXCLUIU', 'Candidatos', `Candidato removido da seleção de ${selecao.cargo} (${selecao.data}).`,
        { ref: { cargo: selecao.cargo, data: selecao.data, candidato: id }, escopo: escopoDaSelecao(selecao) });
    }));

  // Módulo Seleções (a planilha no sistema). O log diz o QUE foi: lançar
  // depois do fato é "lancamento" e corrigir é "edicao" — nenhum dos dois vira
  // "Conduziu a seleção" no e-mail das 18h de quem só digitou.
  const wrappedSalvarSelecao = (campos: Omit<Selecao, 'id'>, id?: string) =>
    executeWithLoading(id ? 'Salvando a seleção...' : 'Registrando a seleção...', async () => {
      const ref = { cargo: campos.cargo, sede: campos.sede, data: campos.data, convocados: campos.convocados };
      if (id) {
        const antes = selecoes.find(s => s.id === id);
        await updateSelecao(id, campos);
        // A data dos candidatos acompanha a do dia: é por ela (`dataISO`) que
        // a lista ao vivo dos 60 dias os acha. Remarcar uma seleção antiga
        // para hoje sem isto deixava os nomes dela fora da tela.
        if (antes && campos.data && campos.data !== antes.data) {
          for (const c of await daSelecao(antes)) await gravarCandidatoNaUnidade(c.id, { data: campos.data });
        }
        await logAction('ALTEROU', 'Seleções', `Seleção de ${campos.cargo} (${campos.data}) corrigida no módulo Seleções.`, { ref: { ...ref, tipo: 'edicao' }, escopo: unidadeDe(selecoes.find(s => s.id === id)) });
      } else if (campos.status === 'realizado') {
        await addSelecao(campos);
        await logAction('CRIOU', 'Seleções', `Seleção já realizada lançada: ${campos.cargo} em ${campos.sede}, ${campos.data} — ${campos.compareceram} de ${campos.convocados} compareceram.`,
          { ref: { ...ref, compareceram: campos.compareceram, tipo: 'lancamento' }, escopo: unidadeDe(campos) });
      } else {
        await addSelecao(campos);
        await logAction('CRIOU', 'Seleções', `Seleção agendada: ${campos.cargo} em ${campos.sede}, ${campos.data} — ${campos.convocados} convocado(s).`, { ref, escopo: unidadeDe(campos) });
      }
    });

  // Painel admin do Coordenador: vê/gerencia só a UNIDADE dele (Colégio OU
  // Universidade, conforme a região da sede do usuário). Usuário sem sede conta
  // como Colégio. Admin vê tudo.
  const adminUsuarios = useMemo(() => isCoord ? (usuarios || []).filter(u => sedeEhUniversidade(sedes, u.sede) === usuarioEhUni) : (usuarios || []), [usuarios, isCoord, sedes, usuarioEhUni]);
  const adminSedes = useMemo(() => isCoord ? (sedes || []).filter(s => ((s.regiao || '').toLowerCase() === REGIAO_UNIVERSIDADE) === usuarioEhUni) : (sedes || []), [sedes, isCoord, usuarioEhUni]);
  const adminRegioes = useMemo(() => isCoord ? (regioes || []).filter(r => ((r.nome || '').toLowerCase() === REGIAO_UNIVERSIDADE) === usuarioEhUni) : (regioes || []), [regioes, isCoord, usuarioEhUni]);
  // Logs: o recorte por unidade já vem do banco (regra + consulta em useLogs).
  const adminLogs = logs || [];

  // Custom global confirmation modal & loading state
  const [globalLoading, setGlobalLoading] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    onConfirm: () => void | Promise<void>;
    confirmText?: string;
    cancelText?: string;
  } | null>(null);

  const askConfirmation = (title: string, message: string, onConfirm: () => void | Promise<void>, confirmText?: string) => {
    setConfirmModal({
      title,
      message,
      onConfirm,
      confirmText
    });
  };

  const executeWithLoading = async (message: string, task: () => Promise<void>) => {
    setGlobalLoading(message);
    try {
      await task();
    } catch (err: any) {
      notify(`Erro no processamento: ${err.message || err}`, "error");
    } finally {
      setGlobalLoading(null);
    }
  };

  // Wrapped operations for automatic loading states, error notifications and audit logging
  //
  // A quantidade entra no log: 30 vagas abertas de uma vez precisam deixar UMA
  // linha que diz 30, senão a auditoria mostra uma abertura onde houve trinta.
  const wrappedAddVaga = (vagaInput: any, quantidade = 1) => {
    const quantas = Math.max(1, Math.floor(quantidade) || 1);
    return executeWithLoading(
      quantas > 1 ? `Abrindo ${quantas} vagas no SGPC...` : 'Cadastrando nova vaga no SGPC...',
      async () => {
        await addVagas(vagaInput, quantas);
        await logAction(
          'CRIOU',
          'Vagas',
          quantas > 1
            ? `${quantas} vagas "${vagaInput.vaga}" (Sede: ${vagaInput.sede || selectedSede}) abertas de uma vez.`
            : `Vaga "${vagaInput.vaga}" (Sede: ${vagaInput.sede || selectedSede}) cadastrada.`,
          { ref: { cargo: vagaInput.vaga, sede: vagaInput.sede || selectedSede, quantidade: quantas }, escopo: unidadeDaVaga(vagaInput) },
        );
      },
    );
  };
    
  // Requisições: aceitar cria a vaga (campos extras vão pras observações); recusar registra o motivo.
  const handleAceitarRequisicao = (req: any) =>
    executeWithLoading("Aceitando requisição e criando vaga...", async () => {
      // Pedido de outro sistema: a vaga nasce com o número que ele já recebeu.
      if (req.origem) {
        await aceitarPedidoExterno(req, user?.email || 'sistema');
        await logAction('CRIOU', 'Vagas', `Vaga #${req.vagaCodigo} "${req.cargo}" aberta a partir de pedido do Orkestria.`,
          { ref: { cargo: req.cargo, sede: req.sede }, escopo: req.escopo || unidadeDe({ sede: req.sede }) });
        notify(`Pedido aceito: vaga nº ${req.vagaCodigo} criada.`, 'success');
        return;
      }
      const criada = await addVaga(requisicaoParaVaga(req) as any); // conversão pura e testada (utils/requisicao)
      // Guarda qual vaga nasceu daqui: a requisição mostra "Ver vaga nº 124" e a
      // vaga mostra de qual requisição veio, sem ninguém procurar à mão.
      await updateRequisicao(req.id, {
        status: 'aceita', decididaEm: new Date().toISOString(), decididaPor: user?.email || 'sistema',
        ...(criada ? { vagaId: criada.id, vagaCodigo: criada.codigo } : {}),
      });
      await logAction('CRIOU', 'Vagas', `Vaga${criada ? ` #${criada.codigo}` : ''} "${req.cargo}" criada a partir de requisição (gestor: ${req.gestorSolicitante}).`,
        { ref: { cargo: req.cargo, sede: req.sede }, escopo: unidadeDe({ sede: req.sede }) });
      notify('Requisição aceita — vaga criada!', 'success');
    });

  // Integração (Universidade): operações com loading + auditoria.
  const wrappedAddIntegracao = (i: any) =>
    executeWithLoading("Registrando integração...", async () => {
      await addIntegracao(i);
      await logAction('CRIOU', 'Integrações', `Integração de "${i.nome}" (${i.sede}) registrada.`,
        { ref: { colaborador: i.nome, sede: i.sede }, escopo: unidadeDe(i) });
    });
  // Da conclusão da vaga (29/10/2026): sem tela de carregamento própria — roda
  // dentro da conclusão, que já tem a dela.
  const registrarIntegracaoDaVaga = async (i: any) => {
    await addIntegracao(i);
    await logAction('CRIOU', 'Integrações', `Integração de "${i.nome}" (${i.sede}) registrada ao concluir a vaga.`,
      { ref: { colaborador: i.nome, sede: i.sede }, escopo: unidadeDe(i) });
  };
  const wrappedUpdateIntegracao = (id: string, f: any) =>
    executeWithLoading("Atualizando integração...", async () => {
      const alvo = integracoes.find(x => x.id === id);
      await updateIntegracao(id, f);
      await logAction('ALTEROU', 'Integrações', `Integração de "${f.nome || id}" alterada.`, { escopo: unidadeDe(alvo) });
    });
  const wrappedDeleteIntegracao = (id: string) =>
    executeWithLoading("Excluindo integração...", async () => {
      const alvo = integracoes.find(x => x.id === id);
      await deleteIntegracao(id);
      await logAction('EXCLUIU', 'Integrações', `Integração de "${alvo?.nome || id}" removida.`, { escopo: unidadeDe(alvo) });
    });
  // Consultas (Colégio): operações com loading + auditoria, como nos demais módulos.
  const wrappedAddConsulta = (c: any) =>
    executeWithLoading("Registrando consulta...", async () => {
      await addConsulta(c);
      // Sem `ref` de propósito: consulta é dado de saúde, e o relato diário
      // que vai aos diretores só pode dizer QUANTAS, nunca de quem nem qual.
      await logAction('CRIOU', 'Consultas', `Consulta de "${c.funcionario}" (${c.especialidade}) solicitada em ${c.dataSolicitacao}.`, { escopo: 'colegio' });
    });
  const wrappedUpdateConsulta = (id: string, campos: any) =>
    executeWithLoading("Atualizando consulta...", async () => {
      const alvo = consultas.find(x => x.id === id);
      await updateConsulta(id, campos);
      const virouAtendida = campos.status === 'Atendido' && alvo?.status !== 'Atendido';
      await logAction(
        'ALTEROU',
        'Consultas',
        virouAtendida
          ? `Consulta de "${campos.funcionario || alvo?.funcionario || id}" marcada como Atendido em ${campos.dataAtendimento}.`
          : `Consulta de "${campos.funcionario || alvo?.funcionario || id}" alterada.`,
        { escopo: 'colegio' }
      );
    });
  const wrappedDeleteConsulta = (id: string) =>
    executeWithLoading("Excluindo consulta...", async () => {
      const alvo = consultas.find(x => x.id === id);
      await deleteConsulta(id);
      await logAction('EXCLUIU', 'Consultas', `Consulta de "${alvo?.funcionario || id}" removida.`, { escopo: 'colegio' });
    });

  // Import da planilha "Acompanhamento do período de experiência" da Universidade
  // (abas por campus). Dedupe por colaborador+admissão+sede no hook.
  const handleImportExpUni = (file: File) =>
    executeWithLoading("Importando experiências da Universidade...", async () => {
      const { parseExperienciasUniversidade } = await import('./lib/experienciaUniImport');
      const { experiencias: lidas, warnings } = await parseExperienciasUniversidade(file);
      if (!lidas.length) { notify('Nenhum registro reconhecido na planilha.', 'warning'); return; }
      const res = await importExperiencias(lidas);
      await logAction('CRIOU', 'Experiências', `Import da planilha da Universidade: ${res.adicionadas} adicionada(s), ${res.puladas} pulada(s).`);
      notify(`Importação concluída: ${res.adicionadas} adicionada(s), ${res.puladas} já existiam.${warnings.length ? ` (${warnings.length} aviso(s) no console)` : ''}`, 'success');
      if (warnings.length) console.warn('Avisos do import de experiências (Universidade):', warnings);
    });

  // Import da planilha "Monitoramento Treinamentos" da Universidade (abas por ano).
  // Dedupe pelo codigo-hash estável (re-importar não duplica).
  const handleImportTreinosUni = (file: File) =>
    executeWithLoading("Importando treinamentos da Universidade...", async () => {
      const { parseTreinamentosUniversidade } = await import('./lib/treinamentoUniImport');
      const { treinamentos: lidos, warnings } = await parseTreinamentosUniversidade(file);
      if (!lidos.length) { notify('Nenhum treinamento reconhecido na planilha.', 'warning'); return; }
      const antes = new Set(treinamentos.map(t => t.codigo));
      const novos = lidos.filter(t => !antes.has(t.codigo)).length;
      await importTreinamentos(lidos, false);
      await logAction('CRIOU', 'Treinamentos', `Import da planilha da Universidade: ${novos} novo(s) de ${lidos.length} lido(s).`);
      notify(`Importação concluída: ${novos} novo(s), ${lidos.length - novos} já existiam.${warnings.length ? ` (${warnings.length} aviso(s) no console)` : ''}`, 'success');
      if (warnings.length) console.warn('Avisos do import de treinamentos (Universidade):', warnings);
    });

  // Mudança rápida de status pela tabela (sem overlay de loading): grava direto,
  // loga e dá um retorno discreto. A UI atualiza sozinha pelo onSnapshot.
  const handleStatusIntegracao = async (id: string, status: any) => {
    const alvo = integracoes.find(x => x.id === id);
    try {
      await updateIntegracao(id, { status });
      await logAction('ALTEROU', 'Integrações', `Integração de "${alvo?.nome || id}" → status "${status}".`, { escopo: unidadeDe(alvo) });
    } catch (e: any) {
      notify(e?.message || String(e), 'error');
      return;
    }
    notify(`Status atualizado: ${status}.`, 'success');
  };

  // Padroniza o setor das vagas para os nomes do cadastro (Painel Admin → Setores).
  const handlePadronizarSetores = () =>
    executeWithLoading("Padronizando setores das vagas...", async () => {
      const { atualizadas } = await padronizarSetores((setores || []).map(s => s.nome));
      if (atualizadas > 0) {
        await logAction('ALTEROU', 'Setores', `Padronização de setores: ${atualizadas} vaga(s) ajustada(s) para o cadastro.`);
      }
      notify(atualizadas > 0 ? `${atualizadas} vaga(s) padronizada(s).` : 'Nada a padronizar.', 'success');
    });

  const handleImportIntegracoes = async (list: any[]) => {
    const res = await importIntegracoes(list);
    await logAction('CRIOU', 'Integrações', `Import da planilha de integração: ${res.adicionadas} adicionada(s), ${res.puladas} pulada(s).`);
    return res;
  };

  const handleRecusarRequisicao = (req: any, motivo: string) =>
    executeWithLoading("Recusando requisição...", async () => {
      await updateRequisicao(req.id, { status: 'recusada', motivoRecusa: motivo || '', decididaEm: new Date().toISOString(), decididaPor: user?.email || 'sistema' });
      await logAction('ALTEROU', 'Vagas', `Requisição de "${req.cargo}" (gestor: ${req.gestorSolicitante}) recusada.`, { escopo: req.escopo || unidadeDe({ sede: req.sede }) });
      notify('Requisição recusada.', 'info');
    });

  const wrappedUpdateVaga = (id: string, updatedFields: any) =>
    executeWithLoading("Sincronizando modificação de vaga...", async () => {
      const v = vagas.find(item => item.id === id);
      await updateVaga(id, updatedFields);
      let details = `Vaga #${v?.codigo || id} ("${v?.vaga || ''}") foi alterada.`;
      if (updatedFields.status && v?.status !== updatedFields.status) {
        details += ` Status de "${v?.status || ''}" para "${updatedFields.status}".`;
      }
      if (updatedFields.etapa && v?.etapa !== updatedFields.etapa) {
        details += ` Etapa de "${v?.etapa || ''}" para "${updatedFields.etapa}".`;
      }
      if (updatedFields.responsavel && v?.responsavel !== updatedFields.responsavel) {
        details += ` Responsável alterado para "${updatedFields.responsavel}".`;
      }
      await logAction('ALTEROU', 'Vagas', details, { escopo: unidadeDaVaga(v) });
    });
    
  const wrappedDeleteVaga = (id: string) => 
    executeWithLoading("Removendo vaga e atualizando fluxo...", async () => {
      const v = vagas.find(item => item.id === id);
      await deleteVaga(id);
      await logAction('EXCLUIU', 'Vagas', `Vaga #${v?.codigo || id} ("${v?.vaga || ''}") excluída permanentemente.`, { escopo: unidadeDaVaga(v) });
    });

  // Devolve o id: turma da Infra abre "Quem participou" logo depois de registrar.
  const wrappedAddTreinamento = async (input: any) => {
    let id: string | undefined;
    await executeWithLoading("Sincronizando registro de treinamento...", async () => {
      id = (await addTreinamento(input)) || undefined;
      const onde = (input.sedes?.length ? input.sedes : [input.unidade]).filter(Boolean).join(', ');
      await logAction('CRIOU', 'Treinamentos', `Treinamento sobre "${input.tema || ''}" registrado em "${onde}".`,
        { ref: { tema: input.tema, unidade: input.unidade }, escopo: unidadeDe({ sede: input.unidade }) });
    });
    return id;
  };

  const wrappedDeleteTreinamento = (id: string) => 
    executeWithLoading("Excluindo registro de treinamento...", async () => {
      const t = treinamentos.find(item => item.id === id);
      // Anexos primeiro (lixeira do Drive): se falhar, a turma fica — senão as
      // fotos sobravam no Drive à vista das coordenadoras (29/10/2026).
      await apagarAnexosDaTurma(id);
      // Com presença por nome, a lista sai no mesmo lote (nomes não ficam órfãos).
      if (t?.presencaPelaLista) await apagarTurmaComPresenca(t);
      else await deleteTreinamento(id);
      await logAction('EXCLUIU', 'Treinamentos', `Treinamento #${t?.codigo || id} sobre "${t?.tema || ''}" excluído.`, { escopo: unidadeDe({ escopo: t?.escopo, sede: t?.unidade }) });
    });

  // Presença por nome numa turma da Infra (28/10/2026). O log leva a contagem,
  // nunca os nomes: log não se apaga.
  const wrappedSalvarPresenca = async (turma: Treinamento, participantes: Participante[]) => {
    await salvarPresenca(turma, participantes);
    const fora = participantes.filter(p => p.foraDoQuadro).length;
    await logAction('ALTEROU', 'Treinamentos', `Presença do treinamento #${turma.codigo || turma.id} sobre "${turma.tema}": ${participantes.length} participante(s)${fora ? `, ${fora} fora do quadro do Chromos` : ''}.`,
      { escopo: unidadeDe({ escopo: turma.escopo, sede: turma.unidade }) });
  };

  const wrappedUpdateTreinamento = (id: string, updatedFields: any) =>
    executeWithLoading("Atualizando registro de treinamento...", async () => {
      const t = treinamentos.find(item => item.id === id);
      await updateTreinamento(id, updatedFields);
      // O Administrador pode mudar a unidade da turma (pela sede): a presença acompanha.
      if (t?.presencaPelaLista && updatedFields.unidade !== undefined && updatedFields.unidade !== t.unidade) await realinharPresenca(id);
      await logAction('ALTEROU', 'Treinamentos', `Treinamento #${t?.codigo || id} sobre "${updatedFields.tema || t?.tema || ''}" atualizado.`, { escopo: unidadeDe({ escopo: t?.escopo, sede: t?.unidade }) });
    });

  const wrappedAddExperiencia = (input: any) => 
    executeWithLoading("Gravando acompanhamento de experiência...", async () => {
      await addExperiencia(input);
      await logAction('CRIOU', 'Experiências', `Acompanhamento de experiência criado para o colaborador "${input.colaborador}" (Setor: ${input.setor || ''}).`,
        { ref: { colaborador: input.colaborador, setor: input.setor }, escopo: unidadeDe(input) });
    });

  const wrappedUpdateExperiencia = (id: string, updatedFields: any) => 
    executeWithLoading("Sincronizando status de acompanhamento...", async () => {
      const exp = experiencias.find(item => item.id === id);
      await updateExperiencia(id, updatedFields);
      let details = `Acompanhamento do colaborador "${exp?.colaborador || id}" atualizado.`;
      if (updatedFields.status && exp?.status !== updatedFields.status) {
        details += ` Status alterado de "${exp?.status || ''}" para "${updatedFields.status}".`;
      }
      await logAction('ALTEROU', 'Experiências', details, { escopo: unidadeDe(exp) });
    });

  const wrappedDeleteExperiencia = (id: string) => 
    executeWithLoading("Excluindo registro de experiência...", async () => {
      const exp = experiencias.find(item => item.id === id);
      await deleteExperiencia(id);
      await logAction('EXCLUIU', 'Experiências', `Acompanhamento do colaborador "${exp?.colaborador || ''}" excluído.`, { escopo: unidadeDe(exp) });
    });

  const wrappedAddEntrevista = (input: any) => 
    executeWithLoading("Registrando entrevista de desligamento...", async () => {
      await addEntrevista(input);
      await logAction('CRIOU', 'Entrevistas', `Entrevista de desligamento de "${input.colaborador}" ("${input.funcao || ''}") registrada.`,
        { ref: { colaborador: input.colaborador, funcao: input.funcao }, escopo: escopoParaGravar(escopoLeitor, sedes || [], input.unidade) });
    });

  const wrappedDeleteEntrevista = (id: string) => 
    executeWithLoading("Excluindo entrevista de desligamento...", async () => {
      const ent = entrevistas.find(item => item.id === id);
      await deleteEntrevista(id);
      await logAction('EXCLUIU', 'Entrevistas', `Entrevista de desligamento de "${ent?.colaborador || ''}" removida.`, { escopo: ent?.escopo });
    });

  const wrappedUpdateEntrevista = (id: string, updatedFields: any) =>
    executeWithLoading("Atualizando entrevista de desligamento...", async () => {
      const ent = entrevistas.find(item => item.id === id);
      await updateEntrevista(id, updatedFields);
      await logAction('ALTEROU', 'Entrevistas', `Entrevista de desligamento de "${updatedFields.colaborador || ent?.colaborador || ''}" atualizada.`, { escopo: ent?.escopo });
    });

  const wrappedAddTurnover = (input: any) => 
    executeWithLoading("Processando dados de Headcount & Turnover...", async () => {
      await addTurnover(input);
      await logAction('CRIOU', 'Turnover', `Balanço mensal de Headcount/Turnover cadastrado para o mês/ano "${input.mesAno}".`, { escopo: unidadeDoTurnover(input) });
    });

  const wrappedDeleteTurnover = (id: string) => 
    executeWithLoading("Ajustando logs de indicadores...", async () => {
      const turn = turnover.find(item => item.id === id);
      await deleteTurnover(id);
      await logAction('EXCLUIU', 'Turnover', `Balanço de Headcount/Turnover para o mês "${turn?.mesAno || id}" excluído.`, { escopo: unidadeDoTurnover(turn) });
    });

  const wrappedUpdateTurnover = (id: string, updatedFields: any) =>
    executeWithLoading("Atualizando indicadores de turnover...", async () => {
      const turn = turnover.find(item => item.id === id);
      await updateTurnover(id, updatedFields);
      await logAction('ALTEROU', 'Turnover', `Balanço de Headcount/Turnover para o mês "${updatedFields.mesAno || turn?.mesAno || id}" atualizado.`, { escopo: unidadeDoTurnover(turn) });
    });

  const wrappedAddUsuario = (email: string, role: UserRole, sede?: string, nome?: string) =>
    executeWithLoading("Cadastrando novo perfil de usuário autorizado...", async () => {
      await addUsuario(email, role, sede, nome);
      await logAction('CRIOU', 'Usuários', `Usuário "${email}" convidado como "${role}" na unidade "${sede || 'DT'}".`, { escopo: unidadeDe({ sede }) });
    });

  const wrappedUpdateUsuario = (id: string, email: string, role: UserRole, sede?: string, nome?: string) =>
    executeWithLoading("Atualizando dados do usuário...", async () => {
      await updateUsuario(id, email, role, sede, nome);
      await logAction('ALTEROU', 'Usuários', `Dados do usuário "${email}" atualizados para papel "${role}" e sede "${sede || 'DT'}".`, { escopo: unidadeDe({ sede }) });
    });

  const wrappedDeleteUsuario = (id: string) => 
    executeWithLoading("Bloqueando e removendo acesso organizacional...", async () => {
      const u = usuarios.find(item => item.id === id || item.email === id);
      await deleteUsuario(id);
      // Depois do cadastro, o LOGIN (07/12/2026): derruba a sessão de quem saiu
      // e libera o e-mail para quem herdá-lo — antes era à mão no console do
      // Firebase. Falhou? O cadastro já saiu (o acesso já está bloqueado pelas
      // regras); avisa e dá para repetir excluindo de novo.
      let sobreLogin = '';
      if (isFirebaseEnabled) {
        try {
          const { apagadas } = await excluirLogin(u?.email || id);
          sobreLogin = ` Contas de login apagadas: ${apagadas}.`;
          notify(`Usuário removido.${sobreLogin}`, 'success');
        } catch (e: any) {
          sobreLogin = ' O login NÃO foi apagado (falha ao falar com o servidor) — para repetir: cadastre o e-mail de novo e exclua outra vez.';
          notify(`Acesso removido, mas o login da pessoa não foi apagado (${e?.message || e}). Para tentar de novo: cadastre este e-mail outra vez e exclua de novo.`, 'warning');
        }
      }
      await logAction('EXCLUIU', 'Usuários', `Usuário "${u?.email || id}" removido do sistema.${sobreLogin}`, { escopo: unidadeDe({ escopo: u?.unidade, sede: u?.sede }) });
    });

  const wrappedAddSede = (nome: string, regiao: string, sigla?: string) => 
    executeWithLoading("Registrando nova unidade de sede de operação...", async () => {
      await addSede(nome, regiao, sigla);
      await logAction('CRIOU', 'Sedes', `Sede "${nome}" (${sigla || 'Sem Sigla'}) cadastrada.`);
    });

  const wrappedUpdateSede = (id: string, nome: string, regiao: string, sigla?: string) => 
    executeWithLoading("Atualizando informações da sede...", async () => {
      await updateSede(id, nome, regiao, sigla);
      await logAction('ALTEROU', 'Sedes', `Sede "${nome}" (${sigla || 'Sem Sigla'}) atualizada.`);
    });

  const wrappedDeleteSede = (id: string) => 
    executeWithLoading("Deletando sede de operação...", async () => {
      const s = sedes.find(item => item.id === id);
      await deleteSede(id);
      await logAction('EXCLUIU', 'Sedes', `Sede "${s?.nome || id}" removida.`);
    });

  const wrappedAddRegiao = (nome: string) => 
    executeWithLoading("Cadastrando nova região organizacional...", async () => {
      await addRegiao(nome);
      await logAction('CRIOU', 'Regiões', `Região organizacional "${nome}" criada.`);
    });

  const wrappedDeleteRegiao = (id: string) => 
    executeWithLoading("Sincronizando exclusão de região geográfica...", async () => {
      const r = regioes.find(item => item.id === id);
      await deleteRegiao(id);
      await logAction('EXCLUIU', 'Regiões', `Região "${r?.nome || id}" excluída.`);
    });

  const wrappedUpdateRegiao = (id: string, nome: string) =>
    executeWithLoading("Atualizando região organizacional...", async () => {
      await updateRegiao(id, nome);
      await logAction('ALTEROU', 'Regiões', `Região "${nome}" atualizada.`);
    });

  const wrappedAddCargo = (nome: string) =>
    executeWithLoading("Definindo cargo autorizado para vagas...", async () => {
      await addCargo(nome);
      await logAction('CRIOU', 'Cargos', `Cargo catalogado "${nome}" adicionado.`);
    });

  // O nível é a régua do organograma: mudar um cargo remonta a árvore de todo
  // mundo que o ocupa, então vai para o log como qualquer alteração estrutural.
  const wrappedDeleteCargo = (id: string) => 
    executeWithLoading("Sincronizando remoção do cargo catalogado...", async () => {
      const c = cargos.find(item => item.id === id);
      await deleteCargo(id);
      await logAction('EXCLUIU', 'Cargos', `Cargo catalogado "${c?.nome || id}" excluído.`);
    });

  const wrappedAddSetor = (nome: string) => 
    executeWithLoading("Definindo setor autorizado...", async () => {
      await addSetor(nome);
      await logAction('CRIOU', 'Setores', `Setor catalogado "${nome}" adicionado.`);
    });

  const wrappedDeleteSetor = (id: string) => 
    executeWithLoading("Sincronizando remoção do setor catalogado...", async () => {
      const s = setores.find(item => item.id === id);
      await deleteSetor(id);
      await logAction('EXCLUIU', 'Setores', `Setor catalogado "${s?.nome || id}" excluído.`);
    });


  const handleSpreadsheetImport = async () => {
    if (!importFile) {
      notify("Selecione uma planilha .xlsx para importar.", "warning");
      return;
    }
    if (!importSelection.vagas && !importSelection.treinamentos && !importSelection.entrevistas) {
      notify("Selecione pelo menos um módulo para importar.", "warning");
      return;
    }

    setImportingSpreadsheet(true);
    try {
      const { parseSgpcSpreadsheet } = await import('./lib/spreadsheetImport');
      const parsed = await parseSgpcSpreadsheet(importFile);
      const importedCounts = {
        vagas: 0,
        treinamentos: 0,
        entrevistas: 0
      };

      if (importSelection.vagas) {
        await importVagas(parsed.vagas, importReplace);
        importedCounts.vagas = parsed.vagas.length;
      }
      if (importSelection.treinamentos) {
        await importTreinamentos(parsed.treinamentos, importReplace);
        importedCounts.treinamentos = parsed.treinamentos.length;
      }
      if (importSelection.entrevistas) {
        await importEntrevistas(parsed.entrevistas, importReplace);
        importedCounts.entrevistas = parsed.entrevistas.length;
      }

      const summary = [
        importSelection.vagas ? `${importedCounts.vagas} vagas` : null,
        importSelection.treinamentos ? `${importedCounts.treinamentos} treinamentos` : null,
        importSelection.entrevistas ? `${importedCounts.entrevistas} entrevistas` : null
      ].filter(Boolean).join(', ');

      await logAction('CRIOU', 'Vagas', `Importação de planilha SGPC concluída: ${summary}. Modo: ${importReplace ? 'substituição' : 'adição sem duplicar'}.`);
      notify(`Importação concluída: ${summary}.`, parsed.warnings.length ? "warning" : "success");
      if (parsed.warnings.length) {
        console.warn("Avisos da importação SGPC:", parsed.warnings.slice(0, 30));
      }
      setImportFile(null);
    } catch (err: any) {
      console.error(err);
      notify(`Erro ao importar planilha: ${err.message || err}`, "error");
    } finally {
      setImportingSpreadsheet(false);
    }
  };

  // Recalcula os vencimentos das experiências em andamento a partir da admissão,
  // pelos prazos da unidade de cada uma (45/75 ou 45/90). Idempotente.
  const handleRecalcularExperiencias = () => {
    const emAndamento = experiencias.filter(e => e.status === 'EM_ANALISE' || e.status === 'PRORROGADO');
    if (!emAndamento.length) {
      notify("Não há experiências em andamento para recalcular.", "info");
      return;
    }
    askConfirmation(
      "Recalcular vencimentos de experiência",
      `Recalcular os prazos (Universidade 45/75, Colégio 45/90) de ${emAndamento.length} experiência(s) em andamento a partir da data de admissão? Só altera as que estiverem diferentes.`,
      () => executeWithLoading("Recalculando vencimentos de experiência...", async () => {
        const mudancas = prazosARecalcular(emAndamento, unidadeDe);
        for (const { e, termino1, termino2 } of mudancas) await updateExperiencia(e.id, { termino1, termino2 });
        const alterados = mudancas.length;
        await logAction('ALTEROU', 'Experiências', `Recálculo em lote dos vencimentos: ${alterados} de ${emAndamento.length} em andamento atualizado(s).`);
        notify(`Recálculo concluído: ${alterados} registro(s) atualizado(s).`, "success");
      })
    );
  };

  // Migração one-time: reconstrói pausadaDesde das vagas já pausadas, lendo nos
  // logs quando cada uma foi pausada (evento "Status de ... para PAUSADA/SUSPENSA"),
  // para o SLA congelar retroativamente. Idempotente; só preenche as que faltam.
  const handleBackfillPausas = () => {
    const pausadas = vagas.filter(v => (v.status === 'PAUSADA' || v.status === 'SUSPENSA') && !v.pausadaDesde);
    if (!pausadas.length) {
      notify("Nenhuma vaga pausada sem data de pausa registrada.", "info");
      return;
    }
    if (!logs.length) {
      notify("Logs ainda não carregados (é preciso ser administrador).", "warning");
      return;
    }
    askConfirmation(
      "Recalcular pausas pelos logs",
      `Reconstruir a data de pausa de ${pausadas.length} vaga(s) pausada(s) a partir dos logs e congelar o SLA delas retroativamente? Só altera as que ainda não têm a data.`,
      () => executeWithLoading("Reconstruindo datas de pausa pelos logs...", async () => {
        let ok = 0;
        let semLog = 0;
        // A escuta traz só os últimos 45 dias: a pausa pode ser mais antiga.
        const todosOsLogs = await carregarLogsAnteriores('tudo');
        for (const v of pausadas) {
          const marca = `#${v.codigo}`;
          const statusLogs = todosOsLogs
            .filter(l => l.modulo === 'Vagas' && l.detalhes.includes(marca) && /Status de ".*?" para ".*?"/.test(l.detalhes))
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          let inicio: string | null = null;
          for (const l of statusLogs) {
            const m = l.detalhes.match(/Status de "(.*?)" para "(.*?)"/);
            if (!m) continue;
            const dePausado = m[1] === 'PAUSADA' || m[1] === 'SUSPENSA';
            const paraPausado = m[2] === 'PAUSADA' || m[2] === 'SUSPENSA';
            if (!paraPausado) break; // a mudança mais recente já tirou da pausa — para
            if (!dePausado) { inicio = l.timestamp; break; } // entrou na pausa aqui (vindo de status ativo)
            // pausado -> pausado (ex.: PAUSADA -> SUSPENSA): continua procurando o início real
          }
          if (inicio) {
            await updateVaga(v.id, { pausadaDesde: dataISOLocal(new Date(inicio)) });
            ok++;
          } else {
            semLog++;
          }
        }
        await logAction('ALTEROU', 'Vagas', `Backfill de pausas pelos logs: ${ok} vaga(s) com SLA congelado retroativamente${semLog ? `; ${semLog} sem registro de pausa nos logs` : ''}.`);
        notify(`Concluído: ${ok} vaga(s) ajustada(s)${semLog ? `; ${semLog} sem registro nos logs` : ''}.`, "success");
      })
    );
  };

  // Track Auth state if Firebase is active
  useEffect(() => {
    if (isFirebaseEnabled && auth) {
      const unsubscribe = auth.onAuthStateChanged(async (currentUser: any) => {
        if (currentUser) {
          // Outra pessoa entrou neste navegador sem a anterior ter saído: o
          // cache local (IndexedDB) ainda tem os dados dela, e ele não passa
          // pelas regras do banco. Apaga e recomeça antes de abrir qualquer tela.
          const dono = donoDoCache();
          if (dono && dono !== currentUser.uid) {
            if (await limparDadosDoNavegador()) {
              registrarDonoDoCache(currentUser.uid);
              window.location.reload();
            } else {
              // Não deu para apagar (outra aba aberta): NÃO abre o sistema com o
              // cache do outro. Sem recarregar sozinho — viraria um laço.
              setCacheDeOutraPessoa(true);
              setAuthReady(true);
            }
            return;
          }
          registrarDonoDoCache(currentUser.uid);
          setUser(currentUser);
        } else {
          try {
            const savedMock = localStorage.getItem('ats_simulated_user');
            if (savedMock) {
              setUser(JSON.parse(savedMock));
            } else {
              setUser(null);
            }
          } catch (e) {
            setUser(null);
          }
        }
        setAuthReady(true);
      });
      return unsubscribe;
    } else {
      try {
        const savedMock = localStorage.getItem('ats_simulated_user');
        if (savedMock) {
          setUser(JSON.parse(savedMock));
        }
      } catch (e) {
        setUser(null);
      }
      setAuthReady(true);
    }
  }, []);

  const handleSimulatedLogin = (email: string, name: string) => {
    const mockUser = {
      email,
      displayName: name,
      photoURL: null as string | null,
      uid: 'mock-uid-12345'
    };
    setUser(mockUser);
    localStorage.setItem('ats_simulated_user', JSON.stringify(mockUser));
    notify(`Entrou como ${name} (Demonstração)`, "success");
  };

  /**
   * Login com Google. `auth/provider-already-linked` (e afins, ERROS_DE_CONTA)
   * pode ser sessão antiga presa no navegador — o Firebase tenta VINCULAR em
   * vez de entrar. O app nunca vincula provedor, então limpamos a sessão local
   * e tentamos UMA vez antes de mostrar erro. Se persistir, o caso real costuma
   * ser e-mail que mudou de dono (mensagem em lib/acessoLogin).
   */
  const autenticarComGoogle = async (jaLimpou = false): Promise<void> => {
    if (!isFirebaseEnabled || !auth) {
      handleSimulatedLogin("guizen2006@gmail.com", "Guilherme Zen");
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
      notify("Login efetuado com sucesso!", "success");
    } catch (err: any) {
      console.warn("Erro ao fazer login via popup:", err);
      const code = err?.code || '';

      if (ERROS_DE_CONTA.includes(code) && !jaLimpou) {
        try { await signOut(auth); } catch (e) { /* já estava deslogado */ }
        return autenticarComGoogle(true); // segunda tentativa, sessão limpa
      }
      const { texto, tipo } = mensagemDeErroLogin(code);
      notify(texto, tipo);
    }
  };

  const handleLogin = async () => { await autenticarComGoogle(); };

  const handleLogout = async () => {
    if (auth && isFirebaseEnabled) {
      await signOut(auth);
      // Sair apaga os dados que o app guardou neste navegador (cache do banco
      // e cópias das listas): no computador do RH, o próximo a sentar não os
      // encontra. Recarrega porque o banco fica encerrado depois disso.
      const limpou = await limparDadosDoNavegador();
      if (!limpou) window.alert('Você saiu. Feche as outras abas do sistema neste navegador para apagar os dados guardados nele.');
      window.location.reload();
      return;
    }
    setUser(null);
    localStorage.removeItem('ats_simulated_user');
    notify("Você se desconectou com sucesso.", "info");
  };

  // Enquanto a autenticação não resolveu, ou já logado mas carregando os dados,
  // mostra o spinner. Sem usuário (após authReady), cai direto na tela de login —
  // sem ficar preso no "Carregando" quando o Firestore nega leitura ao anônimo.
  if (cacheDeOutraPessoa) {
    return (
      <div className="min-h-screen grid place-items-center p-6" style={{ background: 'var(--chao)' }}>
        <div className="painel max-w-md p-6 space-y-3 text-center">
          <h1 className="text-lg font-bold" style={{ color: 'var(--tinta)' }}>Feche as outras abas do SGPC</h1>
          <p className="text-[14px]" style={{ color: 'var(--tinta-2)' }}>
            Este navegador ainda guarda os dados de quem usou o sistema antes de você. Para apagá-los, feche as outras abas do SGPC abertas aqui e clique em Tentar de novo.
          </p>
          <button type="button" className="btn btn-primario" onClick={() => window.location.reload()}>Tentar de novo</button>
        </div>
      </div>
    );
  }

  // Conta sem cadastro: antes do carregamento, que nunca terminaria (toda
  // leitura é negada). Só com a resposta do banco — quem tem cadastro e ainda
  // carrega segue no BootLoader, sem piscar esta tela (07/12/2026).
  if (authReady && mostrarAcessoNaoLiberado({ logado: !!user, firebase: isFirebaseEnabled, cadastro })) {
    return <AcessoNaoLiberado email={user?.email} onSair={handleLogout} />;
  }

  if (!authReady || (user && (loading || loadingMetadata || loadingOps))) {
    return <BootLoader />;
  }

  if (!user) {
    return (
      <>
        <LoginPage 
          onLogin={handleLogin} 
          isFirebaseEnabled={isFirebaseEnabled}
          onSimulatedLogin={handleSimulatedLogin}
        />
        {toast && (
          <div 
            id="toast-notification"
            role="status"
            aria-live="polite"
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[150] flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border animate-in fade-in slide-in-from-top-4 duration-300 max-w-md w-[90%] bg-slate-900 border-slate-800"
          >
            <div 
              className="w-2 h-2 rounded-full shrink-0 animate-ping" 
              style={{
                backgroundColor: COR_TOAST[toast.type] || COR_TOAST.info
              }} 
            />
            <div className="flex-1 text-xs font-semibold text-slate-200 leading-normal">
              {toast.message}
            </div>
            <button 
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-slate-200 text-sm font-bold ml-2 hover:bg-slate-850 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors"
            >
              &times;
            </button>
          </div>
        )}
      </>
    );
  }

  // Mesma tela de cima, para o caso que chega aqui (modo demonstração com
  // usuário fora da lista local).
  if (!isAuthorized) {
    return <AcessoNaoLiberado email={user?.email} onSair={handleLogout} />;
  }

  // Vagas que passaram da meta na etapa atual — o mesmo critério do cartão do Kanban.
  const vagasAtrasadas = scopedVagas.filter(vagaAtrasada).length;
  // Mesma ordem do menu antigo (pedido: nada muda de lugar); só ganhou grupos com nome.
  const itensMenu: ItemMenu[] = [
    { id: 'home', rotulo: 'Início', Icone: House, grupo: '' },
    { id: 'dashboard', rotulo: 'Indicadores', Icone: BarChart3, grupo: '' },
    { id: 'vagas', rotulo: 'Vagas', Icone: Layers, grupo: 'Recrutamento', badge: vagasAtrasadas, badgeTitulo: `${vagasAtrasadas} vagas passaram da meta de ${SLA_META_DIAS} dias na etapa` },
    ...(podeVerRequisicoes ? [{ id: 'requisicoes', rotulo: 'Requisições', Icone: Inbox, grupo: 'Recrutamento', badge: requisicoesPendentes, badgeTitulo: `${requisicoesPendentes} requisições esperando resposta` }] : []),
    ...(podeVerSelecoes ? [{ id: 'selecoesLista', rotulo: 'Seleções', Icone: Sheet, grupo: 'Recrutamento' }] : []),
    ...(podeVerResumoDia ? [{ id: 'selecoes', rotulo: 'Resumo do Dia', Icone: Users, grupo: 'Recrutamento' }] : []),
    { id: 'treinamentos', rotulo: 'Treinamentos', Icone: GraduationCap, grupo: 'Pessoas' },
    { id: 'experiencias', rotulo: 'Experiência', Icone: ShieldCheck, grupo: 'Pessoas' },
    { id: 'entrevistas', rotulo: 'Entrevistas', Icone: HeartCrack, grupo: 'Pessoas' },
    { id: 'turnover', rotulo: 'Turnover', Icone: Percent, grupo: 'Pessoas' },
    { id: 'organograma', rotulo: 'Organograma', Icone: Network, grupo: 'Pessoas' },
    ...(podeVerIntegracao ? [{ id: 'integracao', rotulo: 'Integração', Icone: UserPlus, grupo: 'Pessoas' }] : []),
    ...(podeVerConsultas ? [{ id: 'consultas', rotulo: 'Consultas', Icone: ClipboardList, grupo: 'Pessoas' }] : []),
    ...((isAdmin || isCoord) ? [{ id: 'admin', rotulo: 'Admin', Icone: Settings, grupo: 'Sistema' }] : []),
  ];

  return (
    <div className="casca relative h-screen w-screen bg-slate-50 font-sans antialiased text-slate-700 flex flex-col overflow-hidden">
      {/* Enfeites de época (ligados/desligados pelo admin no painel) 🎉 */}
      {ENFEITES.filter(e => e.Comp && enfeiteAtivo(e)).map(e => { const Comp = e.Comp!; return <Comp key={e.id} />; })}
      {/* Barra do topo: só abaixo de lg, onde o menu vira gaveta. */}
      <header className="casca-topo no-print">
        <button type="button" onClick={() => setMenuAberto(true)} aria-label="Abrir menu de navegação" aria-expanded={menuAberto} aria-controls="menu-principal">
          <Menu className="w-5 h-5" />
        </button>
        <LogoSGPC className="casca-logo" />
        <strong>SGPC</strong>
        <span>{itensMenu.find(i => i.id === activeTab)?.rotulo}</span>
      </header>

      {/* Main Layout Area - Glued to side and bottom */}
      <div className="casca-corpo flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">

        <MenuLateral
          itens={itensMenu}
          ativo={activeTab}
          irPara={id => setActiveTab(id as Aba)}
          aberto={menuAberto}
          fechar={() => setMenuAberto(false)}
          usuario={user ? {
            nome: user.displayName || 'Gestor',
            foto: user.photoURL,
            papel: userRole,
            sede: isViewer ? 'Todas as sedes' : (sedes.find(s => s.nome.toLowerCase() === selectedSede?.toLowerCase())?.sigla || selectedSede),
          } : null}
          sair={handleLogout}
          conectado={usingFirebase}
          campanha={campanha}
        />

        {/* Dynamic Content Pane - scrollable workspace */}
        <ProvedorBanco candidatos={candidatos} selecoes={selecoes} marcas={marcasNaoChamar} unidadeDoLeitor={escopoLeitor}
          busca={candidatosLigados ? buscaCandidatos : undefined} corte={corteCandidatos} dono={user?.uid || ''}
          marcar={canManageModules ? marcarNaoChamar : undefined} desfazer={podeDesfazerNaoChamar ? desfazerNaoChamar : undefined}>
        <main className="casca-principal flex-1 bg-slate-50 p-6 lg:p-8 overflow-y-auto min-h-0 h-full">
          {errorMessage && (
            <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 text-xs font-bold flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-500"></span>
              {errorMessage}
            </div>
          )}

          {/* ErrorBoundary por FORA do Suspense: sem isso, um chunk que sumiu
              (deploy novo) derrubava a árvore inteira = tela branca. */}
          <ErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center py-24"><Loader2 className="w-7 h-7 text-indigo-600 animate-spin" /></div>}>
          {activeTab === 'home' && (
            <HomeSection
              mostrarSetembroAmarelo={campanhaSetembro && !campanhaOutubro}
              mostrarOutubroRosa={campanhaOutubro}
              mostrarNatal={campanha?.id === 'natal'}
              vagas={scopedVagas}
              treinamentos={scopedTreinamentos}
              experiencias={scopedExperiencias}
              entrevistas={scopedEntrevistas}
              turnover={scopedTurnover}
              selecoes={podeVerSelecoes ? scopedSelecoes : undefined}
              requisicoes={podeVerRequisicoes ? requisicoes : undefined}
              consultas={podeVerConsultas ? consultas : undefined}
              integracoes={podeVerIntegracao ? scopedIntegracoes : undefined}
              mostrarFechamento={canManageModules}
              podeRegistrarDia={podeVerResumoDia && canManageModules}
              abaSelecoes={podeVerResumoDia ? 'selecoes' : 'selecoesLista'}
              userName={user?.displayName}
              sedes={scopedSedes}
              userSede={scopedUserSede}
              isAdmin={isAdmin || isCoord}
            />
          )}

          {activeTab === 'dashboard' && (
            <RecruitmentDashboard
              vagas={scopedVagas}
              treinamentos={scopedTreinamentos}
              experiencias={scopedExperiencias}
              entrevistas={scopedEntrevistas}
              turnover={scopedTurnover}
              integracoes={scopedIntegracoes}
              selecoes={scopedSelecoes}
              mostrarIntegracao={podeVerIntegracao}
              sedes={scopedSedes}
              userSede={scopedUserSede}
              isAdmin={isAdmin || isCoord}
              relatorioAberto={rota.params.relatorio === '1'}
              // Quem lê candidatos (RH sem Visualizador), com ou sem a lista ao vivo aberta.
              // No modo demo o banco é o navegador: a busca do hook serve.
              lerCandidatos={canManageModules && escopoPronto
                ? (isFirebaseEnabled ? (ids: string[]) => lerCandidatosDasSelecoes(escopoLeitor, ids) : buscaCandidatos.porSelecoes)
                : undefined}
              aoBaixarExcel={({ ano, mes, unidade, pessoas }) => logAction('EXPORTOU', 'Indicadores',
                `Baixou o Excel de seleção de ${String(mes).padStart(2, '0')}/${ano} (${unidade === 'universidade' ? 'Universidade' : 'Colégio'}), com ${pessoas} pessoa(s) na lista.`,
                { escopo: unidade })}
            />
          )}
          
          {activeTab === 'vagas' && (
            <VacancyTable 
              vagas={scopedVagas} 
              updateVaga={wrappedUpdateVaga} 
              deleteVaga={wrappedDeleteVaga} 
              addVaga={wrappedAddVaga}
              addExperiencia={wrappedAddExperiencia}
              addIntegracao={canManageModules ? registrarIntegracaoDaVaga : undefined}
              integracoes={integracoes}
              experiencias={experiencias}
              sedes={scopedSedes}
              cargos={cargos}
              setores={setores}
              addSetor={wrappedAddSetor}
              isAdmin={isAdmin || isCoord}
              selecoes={scopedSelecoes}
              abrirSelecao={podeVerSelecoes ? (id: string) => irPara('selecoesLista', { selecao: id }) : undefined}
              confirmAction={askConfirmation}
              triggerAddModal={triggerAddModal}
              userSede={scopedUserSede}
              userRole={selectedRole}
              focusVaga={vagaFocus}
              logs={logs}
              logsDesde={logsDesde}
              onCarregarLogsAnteriores={carregarTodosOsLogs}
              aoAbrirHistorico={() => setHistoricoDeVagaAberto(true)}
              requisicoes={podeVerRequisicoes ? requisicoes : undefined}
              podeVerSelecoes={podeVerSelecoes}
              // O Kanban conduz os candidatos (nomes = só o RH, sem Visualizador).
              candidatos={canManageModules && podeVerSelecoes ? candidatos : undefined}
              criarSelecao={canManageModules && podeVerSelecoes ? criarSelecao : undefined}
              responsavelPadrao={user?.displayName || ''}
              registrarCandidatos={canManageModules && podeVerSelecoes ? wrappedRegistrarCandidatos : undefined}
              atualizarCandidatos={canManageModules && podeVerSelecoes ? atualizarCandidatos : undefined}
            />
          )}

          {activeTab === 'treinamentos' && (
            <TreinamentosSection
              treinamentos={scopedTreinamentos}
              addTreinamento={wrappedAddTreinamento}
              updateTreinamento={wrappedUpdateTreinamento}
              deleteTreinamento={wrappedDeleteTreinamento}
              sedes={scopedSedes}
              confirmAction={askConfirmation}
              userSede={scopedUserSede}
              isAdmin={isAdmin || isCoord}
              canManage={canManageModules}
              onImportUniversidade={podeVerIntegracao ? handleImportTreinosUni : undefined}
              salvarPresenca={canManageModules ? wrappedSalvarPresenca : undefined}
            />
          )}

          {activeTab === 'experiencias' && (
            <ExperienciasSection
              foco={focoPessoa}
              experiencias={scopedExperiencias}
              addExperiencia={wrappedAddExperiencia}
              updateExperiencia={wrappedUpdateExperiencia}
              deleteExperiencia={wrappedDeleteExperiencia}
              onImportUniversidade={podeVerIntegracao ? handleImportExpUni : undefined}
              confirmAction={askConfirmation}
              sedes={scopedSedes}
              setores={setores}
              userSede={scopedUserSede}
              isAdmin={isAdmin || isCoord}
              canManage={canManageModules}
            />
          )}

          {activeTab === 'entrevistas' && (
            <EntrevistasSection 
              entrevistas={scopedEntrevistas} 
              addEntrevista={wrappedAddEntrevista} 
              updateEntrevista={wrappedUpdateEntrevista}
              deleteEntrevista={wrappedDeleteEntrevista}
              confirmAction={askConfirmation}
              userSede={scopedUserSede}
              isAdmin={isAdmin || isCoord}
              canManage={canManageModules}
            />
          )}

          {activeTab === 'turnover' && (
            <TurnoverSection 
              turnover={scopedTurnover} 
              addTurnover={wrappedAddTurnover} 
              updateTurnover={wrappedUpdateTurnover}
              deleteTurnover={wrappedDeleteTurnover}
              confirmAction={askConfirmation}
              canManage={canManageModules}
            />
          )}

          {activeTab === 'integracao' && podeVerIntegracao && (
            <IntegracoesSection
              integracoes={scopedIntegracoes}
              sedes={sedesIntegracao}
              addIntegracao={wrappedAddIntegracao}
              updateIntegracao={wrappedUpdateIntegracao}
              deleteIntegracao={wrappedDeleteIntegracao}
              importIntegracoes={handleImportIntegracoes}
              onChangeStatus={handleStatusIntegracao}
              confirmAction={askConfirmation}
              notify={notify}
              canManage={canManageModules}
              filtroDaRota={rota.params.situacao || rota.params.admissao ? { situacao: rota.params.situacao, admissao: rota.params.admissao, token: rota.token } : null}
            />
          )}

          {activeTab === 'selecoesLista' && podeVerSelecoes && (
            <SelecoesModulo
              selecoes={scopedSelecoes}
              sedes={sedesIntegracao}
              vagas={scopedVagas}
              foco={focoSelecao}
              novaParaVaga={focoNovaSelecao}
              setores={(setores || []).map(s => s.nome)}
              sedePadrao={scopedUserSede}
              responsavelPadrao={user?.displayName || ''}
              salvarSelecao={canManageModules ? wrappedSalvarSelecao : undefined}
              criarSelecao={canManageModules ? criarSelecao : undefined}
              candidatos={canManageModules ? candidatos : undefined}
              salvarCandidato={canManageModules ? wrappedSalvarCandidato : undefined}
              remarcarCandidato={canManageModules ? wrappedRemarcarCandidato : undefined}
              registrarCandidatos={canManageModules ? wrappedRegistrarCandidatos : undefined}
              removerCandidato={canManageModules ? wrappedRemoverCandidato : undefined}
              garantirCandidatos={canManageModules ? garantirCandidatos : undefined}
              carregarCandidatosDosAnos={canManageModules ? carregarCandidatosDosAnos : undefined}
              // Excluir seleção agendada: decisão da Coordenação (Admin e Coordenador).
              excluirSelecao={isAdmin || isCoord ? excluirSelecao : undefined}
              confirmAction={askConfirmation}
            />
          )}

          {activeTab === 'selecoes' && podeVerResumoDia && (
            <SelecoesSection
              foco={focoDia}
              selecoes={scopedSelecoes}
              vagas={scopedVagas}
              integracoes={scopedIntegracoes}
              entrevistas={scopedEntrevistas}
              consultas={consultas}
              experiencias={scopedExperiencias}
              sedes={sedesIntegracao}
              sedePadrao={scopedUserSede}
              responsavelPadrao={user?.displayName || ''}
              criarSelecao={canManageModules ? criarSelecao : undefined}
              confirmarSelecao={canManageModules ? wrappedConfirmarSelecao : undefined}
              // Candidatos: nome e resultado de teste — só o RH, sem Visualizador.
              candidatos={canManageModules ? candidatos : undefined}
              salvarCandidato={canManageModules ? wrappedSalvarCandidato : undefined}
              remarcarCandidato={canManageModules ? wrappedRemarcarCandidato : undefined}
              registrarCandidatos={canManageModules ? wrappedRegistrarCandidatos : undefined}
              removerCandidato={canManageModules ? wrappedRemoverCandidato : undefined}
              garantirCandidatos={canManageModules ? garantirCandidatos : undefined}
              excluirSelecao={isAdmin || isCoord ? excluirSelecao : undefined}
              atividades={scopedAtividades}
              // Log só para quem as regras deixam ler; para os demais o bloco
              // "No sistema" simplesmente não aparece.
              // Só com tudo que o relato do dia precisa: senão o acumulado sai errado.
              logs={isAdmin || isCoord ? relato.logs : undefined}
              acumulado={isAdmin || isCoord ? acumuladoDoRelato : undefined}
              aoMudarDia={setDiaResumo}
              erroLogs={isAdmin || isCoord ? relato.erro : null}
              usuarios={usuarios}
              diarios={diarios}
              // Visualizador não tem "Meu dia": não faz o trabalho que ele conta.
              salvarMeuDia={canManageModules ? salvarMeuDia : undefined}
              emailAtual={user?.email || ''}
              meuLog={meuLog}
              tarefas={tarefasDiario}
              criarTarefa={canManageModules ? criarTarefa : undefined}
              // Renomear e arquivar mexem na lista de TODO o RH: só quem
              // coordena. A regra do banco confere a mesma coisa.
              ajustarTarefa={isAdmin || isCoord ? ajustarTarefa : undefined}
              apagarTarefa={isAdmin || isCoord ? apagarTarefa : undefined}
              adicionarAtividade={canManageModules ? wrappedAdicionarAtividade : undefined}
              atualizarAtividade={canManageModules ? wrappedAtualizarAtividade : undefined}
              removerAtividade={canManageModules ? wrappedRemoverAtividade : undefined}
              confirmAction={askConfirmation}
            />
          )}

          {activeTab === 'organograma' && (
            <OrganogramaSection
              nos={nosOrganograma}
              funcionarios={scopedFuncionarios}
              cargos={cargos}
              sedes={sedesIntegracao}
              setores={setores}
              adicionarNo={canManageModules ? wrappedAdicionarNo : undefined}
              atualizarNo={canManageModules ? wrappedAtualizarNo : undefined}
              removerNo={canManageModules ? wrappedRemoverNo : undefined}
              confirmAction={askConfirmation}
            />
          )}

          {activeTab === 'consultas' && podeVerConsultas && (
            <ConsultasSection
              consultas={consultas}
              addConsulta={wrappedAddConsulta}
              updateConsulta={wrappedUpdateConsulta}
              deleteConsulta={wrappedDeleteConsulta}
              confirmAction={askConfirmation}
              notify={notify}
              canManage={canManageModules}
            />
          )}

          {activeTab === 'requisicoes' && podeVerRequisicoes && (
            <RequisicoesSection
              requisicoes={requisicoes}
              vagas={scopedVagas}
              mostrarFormulario={isAdmin}
              onAceitar={handleAceitarRequisicao}
              onRecusar={handleRecusarRequisicao}
              canManage={true}
            />
          )}

          {activeTab === 'admin' && (isAdmin || isCoord) && (
            <ErrorBoundary>
              <AdminPanel
                isCoordenador={isCoord}
                enfeites={ENFEITES.map(e => ({ id: e.id, nome: e.nome, ativo: enfeiteAtivo(e) }))}
                onToggleEnfeite={setEnfeite}
                notificacoes={notificacoes}
                salvarNotificacoes={salvarNotificacoes}
                coordUnidadeNome={usuarioEhUni ? 'Universidade' : 'Colégio'}
                usuarios={adminUsuarios}
                sedes={adminSedes}
                regioes={adminRegioes}
                cargos={cargos || []}
                setores={setores || []}
                logs={adminLogs}
                logsDesde={logsDesde}
                onCarregarLogsAnteriores={carregarTodosOsLogs}
                vagas={vagas}
                onPadronizarSetores={handlePadronizarSetores}
                addUsuario={wrappedAddUsuario}
                updateUsuario={wrappedUpdateUsuario}
                deleteUsuario={wrappedDeleteUsuario}
                addSede={wrappedAddSede}
                updateSede={wrappedUpdateSede}
                deleteSede={wrappedDeleteSede}
                addRegiao={wrappedAddRegiao}
                updateRegiao={wrappedUpdateRegiao}
                deleteRegiao={wrappedDeleteRegiao}
                addCargo={wrappedAddCargo}
                deleteCargo={wrappedDeleteCargo}
                addSetor={wrappedAddSetor}
                deleteSetor={wrappedDeleteSetor}
                currentUserEmail={user?.email || 'sistema'}
                confirmAction={askConfirmation}
                importFile={importFile}
                setImportFile={setImportFile}
                importReplace={importReplace}
                setImportReplace={setImportReplace}
                importingSpreadsheet={importingSpreadsheet}
                importSelection={importSelection}
                setImportSelection={setImportSelection}
                onImportSpreadsheet={handleSpreadsheetImport}
                vagasExistentes={vagas}
                onImportarVagasAnuais={importarVagasAnuais}
                selecoesExistentes={selecoes}
                onImportarSelecoes={importSelecoes}
                onSelecoesImportadas={(quantidade, aba) => {
                  logAction('CRIOU', 'Vagas', `Importação de seleções: ${quantidade} evento(s) da aba "${aba}".`).catch((e: any) => notify(e?.message || String(e), 'error'));
                  notify(`${quantidade} evento(s) de seleção importado(s).`, 'success');
                }}
                onVagasAnuaisImportadas={(quantidade, aba) => {
                  logAction('CRIOU', 'Vagas', `Importação da planilha anual: ${quantidade} vaga(s) da aba "${aba}".`).catch((e: any) => notify(e?.message || String(e), 'error'));
                  notify(`${quantidade} vaga(s) importada(s) da aba "${aba}".`, 'success');
                }}
                onRecalcExperiencias={handleRecalcularExperiencias}
                onBackfillPausas={handleBackfillPausas}
              />
            </ErrorBoundary>
          )}
          </Suspense>
          </ErrorBoundary>
        </main>
        <FichaDaPessoa />
        </ProvedorBanco>
      </div>


      {toast && (
        <div 
          id="toast-notification" 
          className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border animate-in fade-in slide-in-from-top-4 duration-300 max-w-md w-[90%] bg-white border-slate-200"
        >
          <div 
            className="w-2 h-2 rounded-full shrink-0 animate-ping" 
            style={{
              backgroundColor: COR_TOAST[toast.type] || COR_TOAST.info
            }} 
          />
          <div className="flex-1 text-xs font-semibold text-slate-700 leading-normal">
            {toast.message}
          </div>
          <button 
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600 text-sm font-bold ml-2 hover:bg-slate-100 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors"
          >
            &times;
          </button>
        </div>
      )}

      {/* Dynamic Global Loading Overlay */}
      {globalLoading && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[110] flex flex-col items-center justify-center p-4 transition duration-300 animate-in fade-in">
          <div className="bg-white/95 border border-slate-205 p-6 rounded-3xl shadow-2xl flex flex-col items-center gap-4 text-center max-w-sm animate-in zoom-in-95">
            <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
            <div className="space-y-1">
              <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-widest">Processando</h4>
              <p className="text-xs text-slate-500 font-semibold">{globalLoading}</p>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Custom Confirm Dialog Modal */}
      {/* Confirmação no modal padrão: abre por cima de qualquer outro modal (excluir
          a partir dos detalhes da vaga, por exemplo). */}
      {confirmModal && (
        <Modal
          largura="sm"
          titulo={confirmModal.title}
          aoFechar={() => setConfirmModal(null)}
          rodape={<>
            <button type="button" className="btn" onClick={() => setConfirmModal(null)}>
              {confirmModal.cancelText || 'Cancelar'}
            </button>
            <button
              type="button"
              className="btn btn-primario"
              onClick={async () => {
                const callback = confirmModal.onConfirm;
                setConfirmModal(null);
                await callback();
              }}
            >
              {confirmModal.confirmText || 'Confirmar'}
            </button>
          </>}
        >
          <p className="text-[14.5px] leading-relaxed" style={{ color: 'var(--tinta-2)' }}>{confirmModal.message}</p>
        </Modal>
      )}

    </div>
  );
}
