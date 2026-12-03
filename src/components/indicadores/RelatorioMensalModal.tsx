/**
 * Relatório mensal para exportar (29/10/2026), no modelo do deck "Indicadores
 * de Setembro" que a Universidade montava à mão no Canva. Os números saem do
 * sistema; o que ele não tem (linha do tempo, comunicação, ações, calendário,
 * fotos) o RH escreve aqui na hora.
 *
 * Os textos ficam como RASCUNHO no navegador (decisão do Guilherme): voltam
 * no mês seguinte naquele computador, sem coleção nova no banco. As fotos
 * entram só no PDF — não sobem para lugar nenhum.
 */
import { useEffect, useMemo, useState } from 'react';
import { Printer, AlertTriangle, ArrowRight, Download } from 'lucide-react';
import { Modal } from '../ui/Modal';
import type { Vaga, Selecao, Experiencia, Integracao, Treinamento, Candidato } from '../../types';
import type { Sede } from '../../hooks/useMetadata';
import { escopoDaSede, type Escopo } from '../../utils/unidade';
import { MESES_LONGOS } from '../../utils/filtroIndicadores';
import { dataISOLocal } from '../../utils/date';
import { dadosDoRelatorio } from '../../utils/relatorioMensal';
import { imprimirRelatorio, type TextosDoRelatorio } from '../../utils/relatorioMensalHtml';
import { listarAnexos, baixarAnexo } from '../../hooks/useAnexos';
import { linhasDosFeriados } from '../../utils/feriados';
import { pendenciasDoMes, abaDaUnidade } from '../../utils/pendenciasDoMes';
import { CHAVE_RELATORIOS_GERADOS, relatoriosGerados } from '../../utils/inicio';
import { excelDoMes, selecoesDoExcel, pessoasNoExcel } from '../../utils/excelDoMes';

const comoDataUrl = (b: Blob) => new Promise<string>(ok => { const r = new FileReader(); r.onload = () => ok(String(r.result || '')); r.onerror = () => ok(''); r.readAsDataURL(b); });

interface Props {
  vagas: Vaga[]; selecoes: Selecao[]; experiencias: Experiencia[]; integracoes: Integracao[]; treinamentos: Treinamento[];
  sedes: Sede[];
  mostrarIntegracao: boolean;
  /**
   * Lê os candidatos destas seleções, uma vez (hooks/useCandidatos › busca.porSelecoes).
   * Ausente = quem está logado não lê candidatos (Visualizador): o botão do Excel não aparece.
   */
  lerCandidatos?: (selecaoIds: string[]) => Promise<Candidato[]>;
  /** Registra o download do Excel na auditoria (sem nomes). */
  aoBaixarExcel?: (info: { ano: number; mes: number; unidade: Escopo; pessoas: number }) => Promise<void>;
  aoFechar: () => void;
}

/**
 * O que a pessoa escolheu nesta sessão (unidade, mês, destaque, fotos): sair
 * para resolver uma pendência e voltar não perde nada — antes as fotos sumiam
 * ao fechar (revisão de operação, 30/10/2026). Só na memória da aba: as fotos
 * nunca vão para o armazenamento do navegador.
 */
const sessao = { ano: 0, mes: 0, unidade: '' as Escopo | '', destaques: new Map<string, string>(), fotos: new Map<string, string[]>() };
function useFotos(chave: string): [string[], (l: string[] | ((x: string[]) => string[])) => void] {
  const [, redesenhar] = useState(0);
  const atual = sessao.fotos.get(chave) || [];
  return [atual, l => { sessao.fotos.set(chave, typeof l === 'function' ? l(sessao.fotos.get(chave) || []) : l); redesenhar(x => x + 1); }];
}

const ROTULO: Record<Escopo, string> = { colegio: 'Colégio', universidade: 'Universidade' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Cada texto guardado onde pertence (auditoria, 29/10/2026): linha do tempo por
// ano, comunicação e calendário por mês, o texto do destaque por TEMA — senão o
// parágrafo de setembro saía sob o treinamento de outubro sem ninguém notar.
// Só as ações de R&S passam de um mês para o outro.
// `calendario` ausente = os feriados do mês seguinte, calculados; só vira texto guardado quando o RH edita.
interface DoMes { artes: string; emails: string; calendario?: string }
const MES_VAZIO: DoMes = { artes: '', emails: '', calendario: undefined };
interface Rascunho { linhaDoTempo: Record<number, string[]>; acoes: string; meses: Record<string, DoMes>; destaques: Record<string, string> }
const RASCUNHO_VAZIO: Rascunho = { linhaDoTempo: {}, acoes: '', meses: {}, destaques: {} };
const chave = (u: Escopo) => `sgpc.relatorioMensal.${u}`;
function lerRascunho(u: Escopo): Rascunho {
  try { return { ...RASCUNHO_VAZIO, ...JSON.parse(localStorage.getItem(chave(u)) || '{}') }; } catch { return RASCUNHO_VAZIO; }
}

// Os formatos que a folha embute (HEIC do iPhone, BMP, AVIF ficariam fora do PDF sem aviso).
const TIPOS_DE_FOTO = 'image/png,image/jpeg,image/webp,image/gif';

function lerFotos(arquivos: FileList | null, max: number): Promise<string[]> {
  return Promise.all([...(arquivos || [])].filter(f => TIPOS_DE_FOTO.split(',').includes(f.type)).slice(0, max).map(f => new Promise<string>(ok => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result || ''));
    r.onerror = () => ok('');
    r.readAsDataURL(f);
  }))).then(l => l.filter(Boolean));
}

export function RelatorioMensalModal({ vagas, selecoes, experiencias, integracoes, treinamentos, sedes, mostrarIntegracao, lerCandidatos, aoBaixarExcel, aoFechar }: Props) {
  const hoje = new Date();
  // Abre no mês que acabou de fechar (é o que se apresenta) ou no que estava escolhido nesta sessão.
  const [ano, setAnoBruto] = useState(sessao.ano || (hoje.getMonth() === 0 ? hoje.getFullYear() - 1 : hoje.getFullYear()));
  const [mes, setMesBruto] = useState(sessao.mes || (hoje.getMonth() === 0 ? 12 : hoje.getMonth()));
  const setAno = (a: number) => { sessao.ano = a; setAnoBruto(a); };
  const setMes = (m: number) => { sessao.mes = m; setMesBruto(m); };

  const unidadeDe = (r: { escopo?: Escopo }, sede?: string) => r.escopo || escopoDaSede(sedes, sede);
  const unidades = useMemo(() => [...new Set([...vagas.map(v => unidadeDe(v, v.sede)), ...selecoes.map(s => unidadeDe(s, s.sede))])].sort() as Escopo[],
    [vagas, selecoes, sedes]);
  const [escolhida, setEscolhidaBruta] = useState<Escopo | ''>(sessao.unidade);
  const setEscolhida = (u: Escopo) => { sessao.unidade = u; setEscolhidaBruta(u); };
  const unidade: Escopo = escolhida || (unidades.includes('universidade') ? 'universidade' : unidades[0] || 'colegio');

  const [rascunho, setRascunho] = useState<Rascunho>(() => lerRascunho(unidade));
  const mudar = (f: (r: Rascunho) => Partial<Rascunho>) => setRascunho(r => {
    const novo = { ...r, ...f(r) };
    try { localStorage.setItem(chave(unidade), JSON.stringify(novo)); } catch { /* sem armazenamento: segue sem rascunho */ }
    return novo;
  });
  const linha = rascunho.linhaDoTempo[ano] || Array(12).fill('');
  const chaveMes = `${ano}-${mes}`;
  const doMesGuardado = { ...MES_VAZIO, ...rascunho.meses[chaveMes] };
  const doMes = { ...doMesGuardado, calendario: doMesGuardado.calendario ?? linhasDosFeriados(mes === 12 ? ano + 1 : ano, mes === 12 ? 1 : mes + 1) };
  const mudarMes = (p: Partial<DoMes>) => mudar(r => ({ meses: { ...r.meses, [chaveMes]: { ...MES_VAZIO, ...r.meses[chaveMes], ...p } } }));

  const chaveDoDestaque = `${unidade}|${chaveMes}`;
  const [destaque, setDestaqueBruto] = useState(sessao.destaques.get(chaveDoDestaque) || '');
  const setDestaque = (f: string | ((d: string) => string)) => setDestaqueBruto(d => {
    const novo = typeof f === 'function' ? f(d) : f;
    sessao.destaques.set(chaveDoDestaque, novo);
    return novo;
  });
  // Cada foto pertence à unidade, ao mês (artes) e ao tema (destaque): a chave
  // separa, e trocar de mês e voltar traz de volta as daquele mês.
  const [fotosCom, setFotosCom] = useFotos(`com|${unidade}|${chaveMes}`);
  const [fotosDest, setFotosDest] = useFotos(`dest|${unidade}|${chaveMes}|${destaque}`);
  const [equipe, setEquipe] = useFotos(`equipe|${unidade}`);
  const fotoEquipe = equipe[0] || '';
  const [erro, setErro] = useState('');
  useEffect(() => { setRascunho(lerRascunho(unidade)); }, [unidade]);
  // Por mês E tema: o mesmo treinamento repetido no mês seguinte começa em branco.
  const chaveDestaque = `${chaveMes}|${destaque}`;
  const destaqueTexto = rascunho.destaques[chaveDestaque] || '';

  const dados = useMemo(() => {
    const daUnidade = <T extends { escopo?: Escopo }>(l: T[], sede: (x: T) => string | undefined) => l.filter(x => unidadeDe(x, sede(x)) === unidade);
    return dadosDoRelatorio({
      ano, mes,
      vagas: daUnidade(vagas, v => v.sede), selecoes: daUnidade(selecoes, s => s.sede), experiencias: daUnidade(experiencias, e => e.sede),
      integracoes: daUnidade(integracoes, i => i.sede), treinamentos: daUnidade(treinamentos, t => t.unidade),
      comIntegracao: mostrarIntegracao && unidade === 'universidade', hojeISO: dataISOLocal(),
    });
  }, [ano, mes, unidade, vagas, selecoes, experiencias, integracoes, treinamentos, mostrarIntegracao, sedes]);
  // O treinamento em destaque segue o mês: troca de mês, volta para o maior.
  // Volta ao destaque escolhido naquele mês (ida e volta de mês não o perde); senão, o maior.
  useEffect(() => {
    const existe = (t?: string) => !!t && dados.treinamentos.some(x => x.tema === t);
    const lembrado = sessao.destaques.get(chaveDoDestaque);
    setDestaque(d => (existe(lembrado) ? lembrado! : existe(d) ? d : dados.treinamentos[0]?.tema || ''));
  }, [dados.treinamentos]);

  const pendencias = useMemo(() => {
    const daUnidade = <T extends { escopo?: Escopo }>(l: T[], sede: (x: T) => string | undefined) => l.filter(x => unidadeDe(x, sede(x)) === unidade);
    return pendenciasDoMes({
      ano, mes, hojeISO: dataISOLocal(), abaSelecoes: abaDaUnidade(unidade),
      vagas: daUnidade(vagas, v => v.sede), selecoes: daUnidade(selecoes, s => s.sede), experiencias: daUnidade(experiencias, e => e.sede),
      integracoes: daUnidade(integracoes, i => i.sede), treinamentos: daUnidade(treinamentos, t => t.unidade),
      comIntegracao: mostrarIntegracao && unidade === 'universidade',
    });
  }, [ano, mes, unidade, vagas, selecoes, experiencias, integracoes, treinamentos, mostrarIntegracao, sedes]);

  const anos = [hoje.getFullYear(), hoje.getFullYear() - 1];
  const mesSeguinte = MESES_LONGOS[mes % 12];

  const exportar = () => {
    const abriu = imprimirRelatorio({
      unidade, logo: `${window.location.origin}/logos/${unidade}.png`, ano, mes, dados,
      textos: { linhaDoTempo: linha, ...doMes, acoes: rascunho.acoes, destaque, destaqueTexto },
      fotos: { comunicacao: fotosCom, destaque: fotosDest, equipe: fotoEquipe },
    });
    setErro(abriu ? '' : 'O navegador bloqueou a janela do relatório. Libere pop-ups para o SGPC e tente de novo.');
    // Gerado: o lembrete "Fechar o relatório" do Início some neste navegador.
    if (abriu) try {
      const gerados = relatoriosGerados();
      const este = `${unidade}|${ano}-${String(mes).padStart(2, '0')}`;
      if (!gerados.includes(este)) localStorage.setItem(CHAVE_RELATORIOS_GERADOS, JSON.stringify([...gerados, este].slice(-24)));
    } catch { /* sem armazenamento: o lembrete do Início só some sozinho depois do 5º dia útil */ }
  };

  // Excel do mês (03/12/2026): os candidatos do mês são lidos só no clique —
  // a lista ao vivo tem os últimos 60 dias, e o mês pedido pode ser mais antigo.
  const [gerandoExcel, setGerandoExcel] = useState(false);
  const [avisoExcel, setAvisoExcel] = useState('');
  const baixarExcel = async () => {
    if (!lerCandidatos || gerandoExcel) return;
    setGerandoExcel(true); setErro(''); setAvisoExcel('');
    try {
      const daUnidade = selecoes.filter(s => unidadeDe(s, s.sede) === unidade);
      const candidatos = await lerCandidatos(selecoesDoExcel(daUnidade, ano, mes).map(s => s.id));
      const abas = excelDoMes({
        ano, mes, unidade: ROTULO[unidade],
        selecoes: daUnidade,
        candidatos, vagasConcluidas: dados.vagas.fechadas,
      });
      const { exportarAbas } = await import('../../utils/xlsxExporter');
      await exportarAbas(`indicadores_selecao_${unidade}_${ano}-${String(mes).padStart(2, '0')}.xlsx`, abas);
      setAvisoExcel(`Excel de ${MESES_LONGOS[mes - 1]} de ${ano} (${ROTULO[unidade]}) baixado.`);
      // Auditoria do download (revisão de segurança, 03/12/2026): quem, quando,
      // qual mês e quantas pessoas — sem nomes. O arquivo já saiu; falhar aqui só avisa.
      if (aoBaixarExcel) {
        try { await aoBaixarExcel({ ano, mes, unidade, pessoas: pessoasNoExcel(abas) }); }
        catch { setErro('O Excel foi baixado, mas o registro do download no histórico falhou. Avise o administrador.'); }
      }
    } catch (e: any) {
      setErro(`Não foi possível gerar o Excel: ${e?.message || e}`);
    } finally {
      setGerandoExcel(false);
    }
  };

  // Fotos anexadas às turmas do destaque (29/10/2026): marcar em vez de procurar no computador.
  // Quem não é RH da unidade recebe 403 da rota e simplesmente não vê esta lista.
  const [daTurma, setDaTurma] = useState<string[]>([]);
  const idsDoDestaque = dados.treinamentos.find(t => t.tema === destaque)?.ids.join(',') || '';
  useEffect(() => {
    setDaTurma([]);
    if (!idsDoDestaque) return;
    let vivo = true;
    (async () => {
      for (const id of idsDoDestaque.split(',')) {
        const anexos = await listarAnexos(id).catch(() => []);
        for (const a of anexos.filter(x => x.tipo.startsWith('image/'))) {
          const url = await baixarAnexo(id, a).then(comoDataUrl).catch(() => '');
          if (!vivo) return;
          if (url) setDaTurma(l => (l.length < 10 ? [...l, url] : l));
        }
      }
    })();
    return () => { vivo = false; };
  }, [idsDoDestaque]);
  const marcar = (url: string) => setFotosDest(l => (l.includes(url) ? l.filter(x => x !== url) : l.length < 2 ? [...l, url] : l));

  const fotos = (rotulo: string, lista: string[], set: (l: string[]) => void, max: number) => (
    <label className="block">
      <span className="rotulo">{rotulo} {lista.length ? `(${lista.length})` : ''}</span>
      <input type="file" accept={TIPOS_DE_FOTO} multiple={max > 1} className="text-[13px]"
        // Esvazia o campo depois de ler: a contagem fica no rótulo, e a mesma foto pode ser escolhida de novo.
        onChange={e => { lerFotos(e.target.files, max).then(set); e.target.value = ''; }} />
    </label>
  );

  return (
    <Modal titulo="Relatório mensal" largura="lg" aoFechar={aoFechar}
      rodape={<>
        <button type="button" className="btn" onClick={aoFechar}>Fechar</button>
        {lerCandidatos && (
          <button type="button" className="btn" onClick={baixarExcel} disabled={gerandoExcel} aria-busy={gerandoExcel}
            title="Resumo do mês e lista de não contratados e desistentes, numa planilha .xlsx">
            <Download aria-hidden="true" />{gerandoExcel ? 'Gerando Excel…' : 'Baixar Excel'}
          </button>
        )}
        <button type="button" className="btn btn-primario" onClick={exportar}><Printer aria-hidden="true" />Gerar PDF</button>
      </>}>
      <div className="space-y-5">
        {erro && <p role="alert" className="erro-form">{erro}</p>}
        <p role="status" className="text-[13px] empty:hidden" style={{ color: 'var(--tinta-2)' }}>{avisoExcel}</p>
        <div className="filtros">
          {unidades.length > 1 && (
            <select className="campo" aria-label="Unidade" value={unidade} onChange={e => setEscolhida(e.target.value as Escopo)}>
              {unidades.map(u => <option key={u} value={u}>{ROTULO[u]}</option>)}
            </select>
          )}
          <select className="campo" aria-label="Mês" value={mes} onChange={e => setMes(Number(e.target.value))}>
            {MESES_LONGOS.map((m, i) => <option key={m} value={i + 1}>{cap(m)}</option>)}
          </select>
          <select className="campo" aria-label="Ano" value={ano} onChange={e => setAno(Number(e.target.value))}>
            {anos.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        <p className="text-[13px]" style={{ color: 'var(--tinta-2)' }}>
          Vagas solicitadas: {dados.vagas.solicitadas} · fechadas: {dados.vagas.fechadas} · convocados: {dados.selecao.total.convocados} ·
          avaliações de experiência: {dados.experiencia.reduce((t, e) => t + e.programadas, 0)} · treinamentos: {dados.treinamentos.length}.
          Os números saem do sistema; os campos abaixo entram como você escrever (vazio = a página não sai).
        </p>

        {pendencias.length > 0 && (
          <section aria-label="Pendências do mês" className="space-y-1.5">
            <p className="text-[13px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--atraso)' }}>
              <AlertTriangle aria-hidden="true" className="w-4 h-4" />Falta lançar para o relatório bater
            </p>
            <p className="text-[12.5px]" style={{ color: 'var(--tinta-3)' }}>
              Cada item abre o lugar certo; o Voltar do navegador traz você de volta para cá, com tudo como estava.
            </p>
            {pendencias.map(p => (
              <details key={p.id} className="rounded-lg border px-3 py-1.5" style={{ borderColor: 'var(--linha)' }}>
                <summary className="text-[13px] cursor-pointer py-0.5">
                  <b className="tabular-nums">{p.itens.length}</b> · {p.titulo} <span style={{ color: 'var(--tinta-3)' }}>— {p.efeito}</span>
                </summary>
                {p.todos && (
                  <a href={p.todos} className="btn btn-sm mt-1.5 inline-flex">Resolver todas de uma vez <ArrowRight aria-hidden="true" /></a>
                )}
                <ul className="mt-1.5 mb-1 space-y-0.5">
                  {p.itens.slice(0, 40).map(i => (
                    <li key={i.id} className="text-[13px] flex flex-wrap gap-x-2">
                      <a href={i.link} className="font-medium underline underline-offset-2" style={{ color: 'var(--acento, #1B4DD8)' }}>{i.principal}</a>
                      <span style={{ color: 'var(--tinta-3)' }}>{i.detalhe}</span>
                    </li>
                  ))}
                  {p.itens.length > 40 && <li className="text-[12.5px]" style={{ color: 'var(--tinta-3)' }}>+{p.itens.length - 40} itens</li>}
                </ul>
              </details>
            ))}
          </section>
        )}

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Linha do tempo de {ano}</summary>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
            {MESES_LONGOS.map((m, i) => (
              <label key={m} className="block">
                <span className="text-[12px]" style={{ color: 'var(--tinta-2)' }}>{cap(m)}</span>
                <textarea className="campo w-full" rows={2} value={linha[i] || ''} placeholder="Um evento por linha"
                  onChange={e => { const v = e.target.value; mudar(r => ({ linhaDoTempo: { ...r.linhaDoTempo, [ano]: linha.map((x, j) => (j === i ? v : x || '')) } })); }} />
              </label>
            ))}
          </div>
        </details>

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Comunicação</summary>
          <div className="grid grid-cols-2 gap-3 mt-2">
            <label className="block"><span className="rotulo">Artes criadas</span>
              <input className="campo w-full tabular-nums" inputMode="numeric" value={doMes.artes} onChange={e => mudarMes({ artes: e.target.value })} /></label>
            <label className="block"><span className="rotulo">E-mails enviados</span>
              <input className="campo w-full tabular-nums" inputMode="numeric" value={doMes.emails} onChange={e => mudarMes({ emails: e.target.value })} /></label>
          </div>
          <div className="mt-2">{fotos('Artes para mostrar (até 3)', fotosCom, setFotosCom, 3)}</div>
        </details>

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Treinamento em destaque</summary>
          {dados.treinamentos.length === 0
            ? <p className="text-[13px] mt-2" style={{ color: 'var(--tinta-3)' }}>Nenhum treinamento lançado neste mês.</p>
            : <div className="space-y-2 mt-2">
                <select className="campo w-full" aria-label="Treinamento em destaque" value={destaque} onChange={e => setDestaque(e.target.value)}>
                  <option value="">Sem página de destaque</option>
                  {dados.treinamentos.map(t => <option key={t.tema} value={t.tema}>{t.tema} · {t.presentes} de {t.previstos}</option>)}
                </select>
                <textarea className="campo w-full" rows={3} placeholder="O que foi feito (um parágrafo por linha)" value={destaqueTexto} disabled={!destaque}
                  onChange={e => { const v = e.target.value; mudar(r => ({ destaques: { ...r.destaques, [chaveDestaque]: v } })); }} />
                {daTurma.length > 0 && (
                  <div>
                    <span className="rotulo">Fotos anexadas à turma — marque até 2</span>
                    <div className="flex flex-wrap gap-2">
                      {daTurma.map((u, i) => (
                        <button key={i} type="button" aria-pressed={fotosDest.includes(u)} onClick={() => marcar(u)}
                          className="w-24 h-18 rounded overflow-hidden" style={{ outline: fotosDest.includes(u) ? '3px solid var(--acento, #1B4DD8)' : '1px solid var(--linha)', outlineOffset: 1 }}>
                          <img src={u} alt={`Foto ${i + 1} da turma`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {fotos(daTurma.length ? 'Ou do computador (até 2)' : 'Fotos (até 2)', fotosDest, setFotosDest, 2)}
              </div>}
        </details>

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Ações de R&amp;S</summary>
          <textarea className="campo w-full mt-2" rows={5} placeholder="Uma ação por linha" value={rascunho.acoes} onChange={e => { const v = e.target.value; mudar(() => ({ acoes: v })); }} />
        </details>

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Calendário de {mesSeguinte}</summary>
          <p className="text-[12.5px] mt-1" style={{ color: 'var(--tinta-3)' }}>Já vem com os feriados (nacionais, do Ceará e de Fortaleza); acrescente ou apague o que quiser.</p>
          <textarea className="campo w-full mt-2" rows={4} placeholder={'Uma data por linha, ex.: 12/10 - Dia das Crianças'} value={doMes.calendario}
            onChange={e => mudarMes({ calendario: e.target.value })} />
        </details>

        <details>
          <summary className="text-[13px] font-semibold cursor-pointer py-1">Foto da equipe (encerramento)</summary>
          <div className="mt-2">{fotos('Foto', equipe, setEquipe, 1)}</div>
        </details>
      </div>
    </Modal>
  );
}
