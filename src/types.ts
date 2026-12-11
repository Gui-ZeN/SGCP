/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Vaga {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string; // Document ID from Firestore
  codigo: number; // Single code
  vaga: string; // Job title
  sede: string; // Branch/Sede
  status: 'ABERTA' | 'FECHADA' | 'PAUSADA' | 'SUSPENSA' | 'DOCUMENTAÇÃO' | 'REABERTA' | 'CANCELADA';
  setor: string; // Department
  sexo?: 'INDIFERENTE' | 'FEMININO' | 'MASCULINO';
  solicitacao: string; // Request date (DD/MM/YYYY)
  solicitante: string; // Requesting manager
  motivo?: string; // Reason
  funcionarioSubstituido?: string; // Employee replaced
  etapa?: string; // Recruitment stage
  etapaDesde?: string; // ISO date (YYYY-MM-DD) da última mudança de etapa — base do "dias nesta etapa" no Kanban por etapa
  pausadaDesde?: string; // ISO date em que foi pausada ('' = não pausada). Congela o relógio do SLA.
  diasPausados?: number; // dias acumulados em pausa, descontados do SLA
  aprovado?: string; // Approved candidate
  observacoes?: string; // Notes
  responsavel?: string; // Handler recruiter
  conclusao?: string; // Completion date
  tempoProcesso?: number; // Days spent
  mesSolicitacao?: string; // Month name text
  mesConclusao?: string; // Month name text completion
  categoria?: string; // Category
  tempoSla?: number; // SLA days
  diasEmAberto?: number; // Open days
  ano?: number; // Fiscal year
  categoriaMotivo?: string; // General motive
  // Funil de candidatos (indicadores do processo): chamados x compareceram x aprovados
  candChamados?: number;
  candCompareceram?: number;
  candAprovados?: number;
  motivoDesistencia?: string; // Motivo padronizado de desistência (lista fixa)
  motivoCancelamento?: string; // Obrigatório ao cancelar (27/10/2026)
  canceladaEm?: string; // ISO date (YYYY-MM-DD) do cancelamento
  origem?: string; // Fonte do registro. Ex.: 'planilha-universidade' (sincronizado de planilha externa; somente-leitura no SGCP). Vazio/ausente = criado no próprio sistema.
}

export interface Treinamento {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  codigo: number;
  dataInicio: string;
  dataTermino?: string;
  mesReferencia: string;
  tema: string;
  tipo: 'Liderança' | 'Integração' | 'Técnico' | 'Operacional' | 'Comportamental';
  facilitador: string;
  publico: string;
  unidade: string;
  hora?: string; // horário da turma (a Universidade roda o mesmo tema em sessões: 13h, 14h…)
  cargaHoraria: number;
  qtdPrevista: number;
  qtdRealizada: number;
  totalHorasFormacao: number;
  valorInvestido: number;
  /** Sedes da turma (28/10/2026): pode reunir várias, todas da mesma unidade. `unidade` guarda a primeira. */
  sedes?: string[];
  /** Turma do público da Infra (ASG): o RH declara, e a presença sai do quadro do Chromos (28/10/2026). */
  infra?: boolean;
  /** Com a presença marcada por nome, `qtdRealizada` é a contagem da lista (`presencas/{id}`). */
  presencaPelaLista?: boolean;
}

/**
 * Quem participou de uma turma (`presencas/{idDaTurma}`, só editor lê). Retrato
 * do momento: quem sair do Chromos depois continua no histórico.
 */
export interface Participante {
  matricula: string;
  nome: string;
  sede: string;
  /** Lançado à mão: não estava no quadro do Chromos (quadro desatualizado). */
  foraDoQuadro?: boolean;
}

export interface Experiencia {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  colaborador: string;
  funcao: string;
  setor: string;
  sede?: string;
  dataAdmissao: string;
  supervisor: string;
  observacoes?: string;
  status: 'EM_ANALISE' | 'PRORROGADO' | 'EFETIVADO' | 'ENCERRADO';
  // Quem tomou a iniciativa do encerramento (só faz sentido em ENCERRADO).
  // 'a_pedido' = o colaborador pediu demissão antes de fechar 45/90 dias.
  // Ausente = encerramentos antigos/importados (iniciativa desconhecida).
  tipoEncerramento?: 'a_pedido' | 'empresa';
  dataPedidoRescisao?: string; // DD/MM/YYYY — data em que o colaborador pediu
  termino1: string; // Calc: admissão + 45 na Universidade; 45º dia no Colégio
  termino2: string; // Calc: admissão + 75 na Universidade; 90º dia no Colégio
  /** A vaga que trouxe esta pessoa (gravado ao concluir a vaga, desde 08/10/2026). */
  vagaId?: string;
  vagaCodigo?: number;
}

export interface Entrevista {
  id: string;
  /** Unidade dona do registro — as regras do Firestore só o entregam a quem é dela (ou Administrador). Ver utils/unidade.ts (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  codigo: number;
  colaborador: string;
  dataEntrevista: string;
  funcao: string;
  unidade: string; // Sector/Branch
  admissao?: string;
  desligamento?: string;
  motivoSaida: string;
  gostavaTrabalho: 'Sim' | 'Não' | 'Parcialmente';
  oqMaisGostava?: string;
  oqMenosGostava?: string;
  notaSalario: number; // 1-5
  notaTreinamento: number; // 1-5
  notaCrescimento: number; // 1-5
  notaRelacionamentoColegas: number; // 1-5
  notaRelacionamentoChefia: number; // 1-5
  notaClimaOrg: number; // 1-5
  voltaria: 'Sim' | 'Não' | 'Talvez';
  sugestoes?: string;
  entrevistador: string;
  // 'form-publico' = respondida pelo próprio ex-colaborador no formulário aberto
  // (/entrevista), sem passar pelo RH. Ausente = registrada por alguém do RH.
  origem?: string;
  // Respondida sem se identificar: `colaborador` vem como 'Anônimo'.
  anonima?: boolean;
}

// Requisição de abertura de vaga (preenchida pelo gestor num formulário público;
// o RH/admin aceita -> vira uma Vaga, ou recusa). Espelha o "Modelo - Requisição".
export interface Requisicao {
  id: string;
  criadaEm: string; // ISO
  cargo: string;
  sede: string;
  setor: string;
  selecao: 'Interna' | 'Externa' | 'Mista';
  tipoContratacao: string; // origem da vaga (substituição, ampliação, temporária...)
  justificativa?: string;
  jornada?: string;
  idade?: string;
  experiencia?: string;
  salarioBeneficios?: string;
  hardSkills?: string;
  softSkills?: string;
  responsabilidades?: string;
  gestorSolicitante: string;
  gestorEmail?: string;
  status: 'pendente' | 'aceita' | 'recusada';
  motivoRecusa?: string;
  decididaEm?: string;  // ISO
  decididaPor?: string; // e-mail do admin que decidiu
  vagaId?: string;      // vaga criada ao aceitar (gravado desde 08/10/2026)
  vagaCodigo?: number;  // o número dela, para o link "Ver vaga nº 124"
  /**
   * Pedido de outro sistema (Orkestria, 04/11/2026), gravado só pela rota
   * `api/vagas-externas`. Com `escopo`, o RH da unidade vê e decide; `vagaCodigo`
   * vem já reservado, e os demais formam a vaga ao aceitar (utils/requisicao).
   */
  origem?: string;
  origemCaso?: string;
  escopo?: 'colegio' | 'universidade';
  funcionarioSubstituido?: string;
  observacoes?: string;
  solicitacao?: string;
  mesSolicitacao?: string;
  ano?: number;
  categoria?: string;
  categoriaMotivo?: string;
}

// Treinamento de Integração (onboarding) — módulo EXCLUSIVO da Universidade.
// Espelha a planilha "Treinamento de integração" (uma aba por campus).
export interface Integracao {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  nome: string;            // colaborador
  funcao?: string;
  setor?: string;
  sede: string;            // campus (nome canônico da sede no sistema)
  admissao?: string;       // DD/MM/YYYY
  supervisor?: string;
  /**
   * "Ausente" (16/11/2026): faltou e o RH decidiu NÃO remarcar — sai dos
   * pendentes. Remarcada, ela volta a "Não realizado" com a nova data.
   */
  status: 'Realizado' | 'Não realizado' | 'Ausente' | 'Desligado';
  dataIntegracao?: string; // texto livre (ex.: "19/08 às 14h")
  responsavel?: string;    // quem aplicou a integração
  contato?: string;
  observacao?: string;
}

// Cadastro de colaboradores (roster). Base p/ aniversariantes (avisar o RH) e
// futuras features. Datas em DD/MM/YYYY (o ano do nascimento é opcional).
export interface Funcionario {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  nome: string;
  dataNascimento: string; // DD/MM/YYYY ou DD/MM
  sede: string;
  setor?: string;
  cargo?: string;
  admissao?: string;      // DD/MM/YYYY
  ativo?: boolean;        // false = desligado (mantém histórico sem aparecer nos avisos)
  observacoes?: string;
}

/**
 * Consulta solicitada por um funcionário do Colégio. Registro simples de fila:
 * quem pediu, o que pediu, quando pediu, se já foi atendido e quando.
 *
 * "Consulta" aqui NÃO tem sentido médico — é só o registro da solicitação.
 * São exatamente os cinco campos pedidos, sem nada além. Funcionário e
 * especialidade são texto livre (não há catálogo de especialidades, e o roster
 * `/funcionarios` ainda não tem tela de cadastro).
 */
export interface Consulta {
  id: string;
  funcionario: string;
  especialidade: string;   // especialidade solicitada
  dataSolicitacao: string; // DD/MM/YYYY
  status: 'No aguardo' | 'Atendido';
  dataAtendimento?: string; // DD/MM/YYYY — só preenchida quando Atendido
}

export interface Turnover {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  mesAno: string; // e.g. "05/2026"
  totalFuncionarios: number;
  totalAdmissao: number;
  pediramSair: number;
  foramDesligados: number;
  /**
   * Unidade do registro. OPCIONAL de propósito: os meses cadastrados antes de
   * 31/08/2026 são consolidados (Colégio + Universidade no mesmo número) e não
   * há como dividi-los depois — ninguém sabe quanto de cada um está ali dentro.
   * Ausente = consolidado; a tela mostra isso em vez de fingir uma unidade.
   *
   * Para separar de verdade, cadastra-se DOIS registros por mês, um de cada
   * unidade. A soma continua dando o total do grupo.
   */
  unidade?: 'colegio' | 'universidade';
}

/**
 * Evento de seleção — um DIA de seleção numa sede, com quantos foram chamados e
 * quantos apareceram. Vem das abas "QUANTI" da planilha de Seleções.
 *
 * Não se liga a uma Vaga de propósito: medido em 27/08/2026, são 220 eventos
 * para 17 vagas pedagógicas, 56 deles com cargo genérico "Professor(a)", e
 * NENHUM cai na mesma data de uma solicitação. A informação que ligaria os dois
 * — qual vaga cada candidato disputava — nunca foi registrada. Ficam como
 * agregado para os indicadores, que é o que a planilha de fato é.
 */
export interface Selecao {
  /** Unidade dona do registro — as regras do banco isolam por ela (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  id: string;
  data: string;            // DD/MM/AAAA — o dia da seleção
  cargo: string;
  sede: string;
  responsavel: string;     // quem do RH conduziu
  origem: 'geral' | 'pedagogico';   // qual aba QUANTI originou
  /** Setor que pediu (a aba GERAL da planilha tem a coluna). Opcional: o histórico importado não tem. */
  setor?: string;
  /** Gestor que pediu a seleção. Opcional, pelo mesmo motivo. */
  gestor?: string;
  convocados: number;
  compareceram: number;
  ausentes: number;
  contratados: number;     // só a aba Geral tem esta coluna; pedagógico vem 0
  desistiram: number;
  /** Motivos de desistência discriminados: { motivo: quantidade }. */
  motivos?: Record<string, number>;
  /** Candidatos marcados "Não contratado" e os motivos ({ motivo: quantidade }) — só nas seleções com `numerosPelaLista`. */
  naoContratados?: number;
  motivosNaoContratacao?: Record<string, number>;
  /** Motivos de quem ficou "Sem interesse na vaga" (07/12/2026) — à parte de `motivos`, que é só da desistência. */
  motivosSemInteresse?: Record<string, number>;
  /**
   * Momento do registro. AUSENTE = realizado: os 220 eventos importados da
   * planilha já tinham acontecido.
   *
   * Existe porque `compareceram: 0` é ambíguo sem ele — um dia agendado que
   * ainda não chegou e um dia em que ninguém apareceu são opostos com o mesmo
   * número. Sem separar, os agendamentos futuros entrariam no funil como 0% e
   * derrubariam a taxa de comparecimento.
   */
  status?: 'agendado' | 'realizado';
  /**
   * Vagas que originaram a convocação, quando agendada a partir delas.
   *
   * É LISTA porque um dia de seleção atende VÁRIAS vagas: chamar 20 pessoas
   * para as 2 vagas de ASG da mesma sede é uma seleção só, não duas. O campo
   * único de antes obrigava a escolher uma vaga e descartar a outra — o vínculo
   * ficava incompleto justamente onde há mais gente envolvida.
   *
   * O vínculo seleção↔vaga foi impossível de reconstruir no histórico (89
   * eventos para 17 vagas, cargo genérico, nenhuma data coincidindo). Quem
   * AGENDA sabe para quais vagas está chamando, então daqui pra frente o
   * vínculo nasce junto. Opcional: no pedagógico chamam "Professor(a)" sem vaga.
   */
  vagaIds?: string[];
  vagaCodigos?: number[];
  /**
   * Os números deste dia saem da lista de candidatos (`numerosDoDia`).
   *
   * Liga quando o primeiro candidato do dia é lançado PELO SISTEMA. Os dias
   * de 2026 importados da planilha têm os nomes só para consulta e ficam sem
   * ele: medido em 23/09/2026, recalcular o passado pela aba nominal derrubava
   * "contratados" de 40 para 24 — a coluna CONTRATADO não era mantida com o
   * mesmo cuidado da QUANTI.
   */
  numerosPelaLista?: boolean;
  /** De onde veio, quando importada por script (ex.: "planilha SELEÇÕES GERAIS (Universidade)"). */
  importadoDe?: string;
  /** @deprecated Formato de vínculo único, anterior à lista. Só leitura. */
  vagaId?: string;
  /** @deprecated Ver `vagaCodigos`. */
  vagaCodigo?: number;
}

/**
 * Um candidato convocado para um dia de seleção — as abas nominais da planilha
 * ("GERAL 2026", "PEDAGÓGICO 2026"). Os números do dia saem desta lista: ver
 * `numerosDoDia` em utils/candidatos.
 *
 * ⚠️ Nome de quem não é funcionário e resultado de teste psicológico: a regra
 * do banco deixa só o RH (sem Visualizador) ler.
 */
export interface Candidato {
  id: string;
  /** Unidade dona do registro — as regras do Firestore só o entregam a quem é dela (ou Administrador). Ver utils/unidade.ts (14/10/2026). */
  escopo?: 'colegio' | 'universidade';
  selecaoId: string;
  /** DD/MM/AAAA — copiado do dia de seleção, para listar sem buscá-lo. */
  data: string;
  nome: string;
  /** AAAA-MM-DD de `data` e o nome normalizado: campos de BUSCA, gravados junto (utils/janelaCandidatos.ts, 19/10/2026). */
  dataISO?: string;
  nomeNorm?: string;
  /** Só dígitos, com DDD (opcional — entra quando colado junto do nome). Identifica a pessoa no Banco de candidatos. */
  telefone?: string;
  resultado: import('./utils/candidatos').ResultadoCandidato;
  contratado?: import('./utils/candidatos').Contratacao;
  /** Rótulo do motivo, quando desistiu ou ficou "Sem interesse na vaga" (07/12/2026). */
  motivo?: string;
  /** Rótulo do motivo, quando "Não contratado" (03/12/2026). Ver MOTIVOS_NAO_CONTRATACAO. */
  motivoNaoContratado?: string;
  /** Meios de contato tentados, quando "Sem retorno" (07/12/2026). Ver MEIOS_DE_CONTATO. */
  contatos?: string[];
  /**
   * DD/MM/AAAA — o dia para onde a pessoa foi remarcada, quando "Remarcado"
   * (11/12/2026). Lá ela é OUTRO candidato, "convocado"; aqui fica só a nota.
   */
  remarcadoPara?: string;
  observacao?: string;
  /**
   * Onde a pessoa está no funil da vaga, conduzido pelo Kanban (desde
   * 08/10/2026): ausente = só convocada/entrevistada; 'testes'; 'documentacao'.
   */
  etapa?: 'testes' | 'documentacao' | null;  // null = voltou (o Firestore guarda o null; undefined sumiria)
  /** A vaga para a qual ela segue (uma seleção pode atender várias vagas). */
  vagaId?: string | null;
}

export interface RecruiterStats {
  responsavel: string;
  totalVagasConcluidas: number;
  totalVagasAndamento: number;
  tempoMedioFechamento: number;
}

export interface DepartmentStats {
  setor: string;
  totalVagas: number;
  tempoMedioFechamento: number;
  vagasPorStatus: Record<string, number>;
}

export interface BranchStats {
  sede: string;
  totalVagas: number;
  tempoMedioFechamento: number;
}
