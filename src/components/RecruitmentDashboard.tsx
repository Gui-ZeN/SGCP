/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Indicadores — repaginado em 23/09/2026, a pedido do RH ("visualmente muito
 * fracos", filtro de sede "todo bugado").
 *
 * Decisões:
 *  - leitor = o RH no dia a dia: primeiro o que precisa de ação, depois o
 *    detalhe por tema;
 *  - ABAS por tema (Visão geral · Vagas · Seleções · Pessoas · Clima &
 *    Turnover) no lugar dos 12 blocos em sequência;
 *  - SEDE e PERÍODO valem para todos os módulos (antes só para vagas), com a
 *    sede resolvida pelo cadastro (utils/filtroIndicadores): o filtro antigo
 *    comparava texto cru e escondia as vagas "DIONISIO TORRES" ao escolher "DT";
 *  - tema Suíço refinado: as peças em ./indicadores/ui.
 *
 * O nome do componente ficou `RecruitmentDashboard` para o App não mudar.
 */
import React, { useMemo, useState } from 'react';
import { Printer, Presentation } from 'lucide-react';
import type { Vaga, Treinamento, Experiencia, Entrevista, Turnover, Integracao, Selecao, Candidato } from '../types';
import type { Sede } from '../hooks/useMetadata';
import { SLA_META_DIAS } from '../constants/hr';
import { diasNestaEtapa, vagaAtrasada } from '../utils/vaga';
import { linkPara } from '../lib/rotas';
import { FiltroMultiplo } from './ui/FiltroMultiplo';
import { estaAtrasada } from '../utils/selecao';
import { normalizeKey } from '../lib/spreadsheetImport';
import { indicadoresSelecao, taxaTurnover } from '../utils/indicadores';
import { formatDateBR, dataISOLocal } from '../utils/date';
import {
  opcoesDeSede, naSede, siglaDaSede, anoMes, anoMesDeMesAno, noPeriodo, anosDosDados, rotuloDoPeriodo,
  MESES_LONGOS, type Periodo,
} from '../utils/filtroIndicadores';
import { RelatorioIndicadores } from './RelatorioSection';
import { AbaVisaoGeral, type AbaId, type ItemDeAtencao, type ResumoDoTema } from './indicadores/AbaVisaoGeral';
import { AbaVagas } from './indicadores/AbaVagas';
import { AbaSelecoes } from './indicadores/AbaSelecoes';
import { AbaPessoas, avaliacoesAVencer, LIMITE_ATRASO_DIAS } from './indicadores/AbaPessoas';
import { AbaClima } from './indicadores/AbaClima';
import { AbaAbsenteismo } from './indicadores/AbaAbsenteismo';
import { RelatorioMensalModal } from './indicadores/RelatorioMensalModal';
import { num, dec, pct } from './indicadores/ui';
import { sedesDaTurma } from '../utils/treinamentos';

interface RecruitmentDashboardProps {
  vagas: Vaga[];
  treinamentos?: Treinamento[];
  experiencias?: Experiencia[];
  entrevistas?: Entrevista[];
  turnover?: Turnover[];
  integracoes?: Integracao[];
  mostrarIntegracao?: boolean;
  sedes?: Sede[];
  userSede?: string;
  isAdmin?: boolean;
  /** Dias de seleção (abas QUANTI + os lançados no sistema). */
  selecoes?: Selecao[];
  /** O relatório mensal aberto pelo endereço (#/indicadores?relatorio=1): o Voltar de uma pendência resolvida cai nele de novo. */
  relatorioAberto?: boolean;
  /** Leitura dos candidatos das seleções do mês (o Excel do relatório). Ausente = não lê candidatos. */
  lerCandidatos?: (selecaoIds: string[]) => Promise<Candidato[]>;
  /** Registra o download do Excel na auditoria (sem nomes). */
  aoBaixarExcel?: (info: { ano: number; mes: number; unidade: 'colegio' | 'universidade'; pessoas: number }) => Promise<void>;
}

const ABAS: { id: AbaId; rotulo: string }[] = [
  { id: 'geral', rotulo: 'Visão geral' },
  { id: 'vagas', rotulo: 'Vagas' },
  { id: 'selecoes', rotulo: 'Seleções' },
  { id: 'pessoas', rotulo: 'Pessoas' },
  { id: 'absenteismo', rotulo: 'Absenteísmo' },
  { id: 'clima', rotulo: 'Clima & Turnover' },
];
const EM_ANDAMENTO = ['ABERTA', 'REABERTA', 'DOCUMENTAÇÃO'];


export const RecruitmentDashboard: React.FC<RecruitmentDashboardProps> = ({
  vagas, treinamentos = [], experiencias = [], entrevistas = [], turnover = [], integracoes = [],
  mostrarIntegracao = false, sedes = [], selecoes = [], userSede, isAdmin = false, relatorioAberto = false, lerCandidatos, aoBaixarExcel,
}) => {
  const [aba, setAba] = useState<AbaId>('geral');

  // ── filtros ──────────────────────────────────────────────────────────────
  // Quem não é admin vê a própria sede (como antes), já pela sigla do cadastro.
  // Sede é de múltipla escolha (regra de 08/10/2026); nada marcado = todas.
  const sedeTravada = !isAdmin && !!userSede;
  const [sedesSel, setSedesSel] = useState<string[]>(() => (sedeTravada ? [siglaDaSede(sedes, userSede) || userSede!] : []));
  const opcoes = useMemo(() => opcoesDeSede(sedes, [
    ...vagas.map(v => v.sede), ...selecoes.map(s => s.sede), ...treinamentos.flatMap(sedesDaTurma),
    ...experiencias.map(e => e.sede), ...integracoes.map(i => i.sede), ...entrevistas.map(e => e.unidade),
  ]), [sedes, vagas, selecoes, treinamentos, experiencias, integracoes, entrevistas]);

  const anos = useMemo(() => anosDosDados([
    ...vagas.map(v => v.solicitacao), ...selecoes.map(s => s.data), ...treinamentos.map(t => t.dataInicio), ...turnover.map(t => t.mesAno),
  ]), [vagas, selecoes, treinamentos, turnover]);
  const anoAtual = new Date().getFullYear();
  // Abre no ano corrente (ou no mais recente com dado): é o que o RH olha.
  const [periodo, setPeriodoBruto] = useState<Periodo>(() => ({ ano: anos.includes(anoAtual) ? anoAtual : (anos[0] ?? null), mes: null }));
  // Os dados chegam do Firestore DEPOIS do primeiro render: sem isto, o ano
  // padrão nascia de uma lista vazia e a tela abria em "todo o período". Só
  // enquanto a pessoa não escolheu nada.
  const escolheuPeriodo = React.useRef(false);
  const setPeriodo: typeof setPeriodoBruto = v => { escolheuPeriodo.current = true; setPeriodoBruto(v); };
  React.useEffect(() => {
    if (escolheuPeriodo.current || !anos.length) return;
    const padrao = anos.includes(anoAtual) ? anoAtual : anos[0];
    setPeriodoBruto(p => (p.ano === padrao ? p : { ano: padrao, mes: null }));
  }, [anos, anoAtual]);

  const daSede = useMemo(() => {
    if (!sedesSel.length) return () => true;
    const testes = sedesSel.map(s => naSede(sedes, s));
    return (rotulo?: string) => testes.some(t => t(rotulo));
  }, [sedes, sedesSel]);
  const f = useMemo(() => {
    const noP = (d?: string) => noPeriodo(periodo, anoMes(d));
    const integSede = integracoes.filter(i => daSede(i.sede));
    return {
      // Cancelada fica fora de todo indicador (27/10/2026): não foi preenchida
      // nem está em andamento.
      vagas: vagas.filter(v => v.status !== 'CANCELADA' && daSede(v.sede)),
      selecoes: selecoes.filter(s => daSede(s.sede) && noP(s.data)),
      selecoesSede: selecoes.filter(s => daSede(s.sede)),
      // Turma de várias sedes conta em qualquer uma delas (28/10/2026).
      treinamentos: treinamentos.filter(t => sedesDaTurma(t).some(daSede) && noP(t.dataInicio)),
      experiencias: experiencias.filter(e => daSede(e.sede) && noP(e.dataAdmissao)),
      experienciasSede: experiencias.filter(e => daSede(e.sede)),
      integracoes: integSede.filter(i => noP(i.admissao)),
      integracoesSemData: integSede.filter(i => !anoMes(i.admissao)).length,
      entrevistas: entrevistas.filter(e => daSede(e.unidade) && noP(e.dataEntrevista)),
      // Turnover não tem sede: só o período.
      turnover: turnover.filter(t => noPeriodo(periodo, anoMesDeMesAno(t.mesAno))),
    };
  }, [vagas, selecoes, treinamentos, experiencias, integracoes, entrevistas, turnover, daSede, periodo]);

  // Estimativa de contratações do Pedagógico: a planilha pedagógica não tem a
  // coluna CONTRATADO, mas o Quadro tem as vagas do setor fechadas no período.
  const fechadasPedagogico = useMemo(() => f.vagas.filter(v =>
    (v.status || '').toUpperCase() === 'FECHADA' && noPeriodo(periodo, anoMes(v.conclusao))
    && normalizeKey(v.setor) === 'pedagogico').length,
  [f.vagas, periodo]);

  // ── visão geral ──────────────────────────────────────────────────────────
  const geral = useMemo(() => {
    const abertas = f.vagas.filter(v => EM_ANDAMENTO.includes((v.status || '').toUpperCase()));
    // Mesmo critério do menu, do Quadro e do Início: dias NA ETAPA.
    const atrasadasVaga = abertas.filter(vagaAtrasada).map(v => ({ v, d: diasNestaEtapa(v) })).sort((a, b) => b.d - a.d);
    const fechadas = f.vagas.filter(v => (v.status || '').toUpperCase() === 'FECHADA' && noPeriodo(periodo, anoMes(v.conclusao)));
    const comTempo = fechadas.filter(v => (v.tempoProcesso || 0) > 0);
    const tempo = comTempo.length ? Math.round(comTempo.reduce((t, v) => t + (v.tempoProcesso || 0), 0) / comTempo.length) : null;

    const sel = indicadoresSelecao(f.selecoes);
    const hojeBR = formatDateBR(dataISOLocal());
    const semConfirmar = f.selecoesSede.filter(s => estaAtrasada(s, hojeBR));

    const aVencer = avaliacoesAVencer(f.experienciasSede, 7);
    const atrasadasExp = aVencer.filter(x => x.dias < 0 && x.dias >= -LIMITE_ATRASO_DIAS);
    const semDesfecho = aVencer.filter(x => x.dias < -LIMITE_ATRASO_DIAS).length;
    const treinados = f.treinamentos.reduce((t, x) => t + (x.qtdRealizada || 0), 0);
    const previstos = f.treinamentos.reduce((t, x) => t + (x.qtdPrevista || 0), 0);
    const efetivados = f.experiencias.filter(e => e.status === 'EFETIVADO').length;
    const pendInteg = f.integracoes.filter(i => i.status === 'Não realizado').length;

    const turn = taxaTurnover(f.turnover);
    const adm = f.turnover.reduce((t, x) => t + (x.totalAdmissao || 0), 0);
    const saidas = f.turnover.reduce((t, x) => t + (x.pediramSair || 0) + (x.foramDesligados || 0), 0);

    const atencao: ItemDeAtencao[] = [];
    const naExperiencia = { rotulo: 'Resolver na Experiência', href: linkPara('experiencias') };
    if (atrasadasExp.length) atencao.push({ id: 'exp-atrasada', gravidade: 'critico', aba: 'pessoas', resolver: naExperiencia,
      texto: `${atrasadasExp.length} avaliação(ões) de experiência atrasada(s)`,
      detalhe: atrasadasExp.slice(0, 3).map(x => `${x.e.colaborador} (${x.marco}, ${-x.dias} d)`).join(' · ') });
    if (atrasadasVaga.length) atencao.push({ id: 'vaga-prazo', gravidade: atrasadasVaga.length > 10 ? 'critico' : 'atencao', aba: 'vagas',
      resolver: { rotulo: 'Resolver em Vagas', href: linkPara('vagas') },
      texto: `${atrasadasVaga.length} vaga(s) passaram de ${SLA_META_DIAS} dias na mesma etapa`,
      detalhe: atrasadasVaga.slice(0, 3).map(x => `nº ${x.v.codigo} ${x.v.vaga} · ${x.d} d`).join(' · ') });
    if (semConfirmar.length) atencao.push({ id: 'sel-confirmar', gravidade: 'atencao', aba: 'selecoes',
      resolver: { rotulo: 'Resolver no Resumo do Dia', href: linkPara('selecoes') },
      texto: `${semConfirmar.length} seleção(ões) passaram sem confirmar quem compareceu`,
      detalhe: 'Confirme na aba Resumo do Dia — até lá, ficam fora dos números.' });
    if (semDesfecho) atencao.push({ id: 'exp-sem-desfecho', gravidade: 'atencao', aba: 'pessoas', resolver: naExperiencia,
      texto: `${semDesfecho} experiência(s) sem desfecho lançado há mais de ${LIMITE_ATRASO_DIAS} dias`,
      detalhe: 'O prazo já passou faz tempo: é efetivar ou encerrar na aba Experiência.' });
    const proximas = aVencer.filter(x => x.dias >= 0);
    if (proximas.length) atencao.push({ id: 'exp-proximas', gravidade: 'atencao', aba: 'pessoas', resolver: naExperiencia,
      texto: `${proximas.length} avaliação(ões) de experiência nos próximos 7 dias`,
      detalhe: proximas.slice(0, 3).map(x => `${x.e.colaborador} · ${x.dias === 0 ? 'hoje' : `em ${x.dias} d`}`).join(' · ') });
    if (mostrarIntegracao && pendInteg) atencao.push({ id: 'integ', gravidade: 'atencao', aba: 'pessoas',
      resolver: { rotulo: 'Resolver na Integração', href: linkPara('integracao') },
      texto: `${pendInteg} integração(ões) pendente(s)`, detalhe: 'Admitidos no período que ainda não fizeram a integração.' });
    if (previstos && pct(treinados, previstos) < 70) atencao.push({ id: 'trein', gravidade: 'atencao', aba: 'pessoas',
      resolver: { rotulo: 'Ver Treinamentos', href: linkPara('treinamentos') },
      texto: `Aproveitamento dos treinamentos em ${pct(treinados, previstos)}%`, detalhe: `${num(treinados)} presentes de ${num(previstos)} previstos.` });

    const temas: ResumoDoTema[] = [
      { aba: 'vagas', titulo: 'Vagas', principal: { valor: num(abertas.length), rotulo: 'em aberto agora' },
        apoio: [{ valor: num(fechadas.length), rotulo: 'fechadas no período' }, { valor: tempo !== null ? `${tempo} d` : '—', rotulo: 'tempo médio de fechamento' }] },
      { aba: 'selecoes', titulo: 'Seleções', principal: { valor: sel.convocados ? `${sel.taxaComparecimento}%` : '—', rotulo: 'dos convocados compareceram' },
        apoio: [{ valor: num(sel.convocados), rotulo: 'convocados' }, { valor: sel.contratacao ? num(sel.contratacao.contratados) : '—', rotulo: 'contratados (Geral)' }] },
      { aba: 'pessoas', titulo: 'Pessoas', principal: { valor: num(treinados), rotulo: 'pessoas treinadas' },
        apoio: [{ valor: num(efetivados), rotulo: 'efetivados na experiência' }, { valor: num(atrasadasExp.length), rotulo: 'avaliações de experiência atrasadas' }] },
      { aba: 'clima', titulo: 'Clima & Turnover', principal: { valor: turn.temDados ? `${dec(turn.taxa)}%` : '—', rotulo: turn.temDados ? `turnover de ${turn.mesAno}` : 'turnover (sem mês lançado)' },
        apoio: [{ valor: num(adm), rotulo: 'admissões' }, { valor: num(saidas), rotulo: 'saídas' }] },
    ];
    return { atencao, temas };
  }, [f, periodo, mostrarIntegracao]);

  const rotuloSede = sedesSel.length ? sedesSel.map(v => opcoes.find(o => o.valor === v)?.rotulo || v).join(', ') : 'Todas as sedes';

  return (
    <div className="space-y-6">
      {/* Cabeçalho: o que é, o recorte, e os filtros numa linha só */}
      <header className="pagina-cab">
        <div className="min-w-0">
          <h1 className="pagina-titulo">Indicadores</h1>
          <p className="inicio-sub">{rotuloSede} · {rotuloDoPeriodo(periodo)}</p>
        </div>
        <div className="no-print pagina-acoes">
          {sedeTravada
            ? <span className="chip" title="Seu acesso é desta sede">Sede: {rotuloSede}</span>
            : <FiltroMultiplo rotulo="Sede" opcoes={opcoes} selecionados={sedesSel} onChange={setSedesSel} todos="todas" />}
          <label className="sr-only" htmlFor="ind-ano">Ano</label>
          <select id="ind-ano" value={periodo.ano ?? ''} onChange={e => setPeriodo({ ano: e.target.value ? Number(e.target.value) : null, mes: null })} className="campo campo-sel">
            {anos.map(a => <option key={a} value={a}>{a}</option>)}
            <option value="">Todo o período</option>
          </select>
          <label className="sr-only" htmlFor="ind-mes">Mês</label>
          <select id="ind-mes" value={periodo.mes ?? ''} disabled={periodo.ano === null}
            onChange={e => setPeriodo(p => ({ ...p, mes: e.target.value ? Number(e.target.value) : null }))} className="campo campo-sel">
            <option value="">Ano inteiro</option>
            {MESES_LONGOS.map((m, i) => <option key={m} value={i + 1}>{m.charAt(0).toUpperCase() + m.slice(1)}</option>)}
          </select>
          <button type="button" onClick={() => window.print()} title="Gerar PDF (pela impressão do navegador)" className="btn">
            <Printer aria-hidden="true" /> Exportar PDF
          </button>
          <button type="button" onClick={() => { window.location.hash = linkPara('dashboard', { relatorio: 1 }); }} title="Relatório do mês em slides, no modelo do RH" className="btn">
            <Presentation aria-hidden="true" /> Relatório mensal
          </button>
        </div>
      </header>

      {/* Capa do PDF */}
      <div className="print-only mb-2 border-b-2 border-slate-900 pb-3">
        <div className="text-2xl font-bold text-slate-900">Indicadores · RH</div>
        <div className="text-sm text-slate-500 font-semibold">{rotuloSede} · {rotuloDoPeriodo(periodo)} · gerado em {new Date().toLocaleDateString('pt-BR')}</div>
      </div>

      {/* Quem está travado na própria sede vê o relatório dela, como o resto da tela. */}
      {relatorioAberto && (
        <RelatorioMensalModal sedes={sedes}
          vagas={sedeTravada ? vagas.filter(v => daSede(v.sede)) : vagas}
          selecoes={sedeTravada ? f.selecoesSede : selecoes}
          experiencias={sedeTravada ? f.experienciasSede : experiencias}
          integracoes={sedeTravada ? integracoes.filter(i => daSede(i.sede)) : integracoes}
          treinamentos={sedeTravada ? treinamentos.filter(t => sedesDaTurma(t).some(daSede)) : treinamentos} mostrarIntegracao={mostrarIntegracao}
          lerCandidatos={lerCandidatos}
          aoBaixarExcel={aoBaixarExcel}
          // replace: fechar não empilha uma volta que reabriria o relatório.
          aoFechar={() => { window.location.replace(linkPara('dashboard')); }} />
      )}

      <nav role="tablist" aria-label="Temas dos indicadores" className="no-print abas">
        {ABAS.map(a => (
          <button key={a.id} role="tab" type="button" aria-selected={aba === a.id} aria-controls={`painel-${a.id}`} id={`aba-${a.id}`}
            onClick={() => setAba(a.id)}>
            {a.rotulo}
          </button>
        ))}
      </nav>

      <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`}>
        {aba === 'geral' && <AbaVisaoGeral atencao={geral.atencao} temas={geral.temas} irPara={setAba} />}
        {aba === 'vagas' && <AbaVagas vagas={f.vagas} sedes={sedes} periodo={periodo} />}
        {aba === 'selecoes' && <AbaSelecoes selecoes={f.selecoes} sedes={sedes} periodo={periodo} fechadasPedagogico={fechadasPedagogico}
          vagas={f.vagas} experiencias={f.experienciasSede} />}
        {aba === 'pessoas' && (
          <div className="space-y-8">
            <AbaPessoas treinamentos={f.treinamentos} experiencias={f.experiencias} experienciasEmCurso={f.experienciasSede}
              integracoes={f.integracoes} integracoesSemData={f.integracoesSemData} mostrarIntegracao={mostrarIntegracao}
              sedes={sedes} periodo={periodo} />
            {/* Cumprimento por sede, no formato do relatório mensal — tem o próprio filtro de mês. */}
            <RelatorioIndicadores
              integracoes={integracoes.filter(i => daSede(i.sede))}
              treinamentos={treinamentos.filter(t => daSede(t.unidade))}
              experiencias={experiencias.filter(e => daSede(e.sede))}
              mostrarIntegracao={mostrarIntegracao}
            />
          </div>
        )}
        {aba === 'absenteismo' && <AbaAbsenteismo periodo={periodo} sedeFiltrada={sedesSel.length > 0} />}
        {aba === 'clima' && <AbaClima turnover={f.turnover} entrevistas={f.entrevistas} sedeFiltrada={sedesSel.length > 0} />}
      </div>
    </div>
  );
};
