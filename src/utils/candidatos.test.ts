import { describe, it, expect } from 'vitest';
import { numerosDoDia, type CandidatoDoDia } from './candidatos';
import { normalizeKey } from '../lib/spreadsheetImport';

const c = (resultado: CandidatoDoDia['resultado'], extra: Partial<CandidatoDoDia> = {}): CandidatoDoDia => ({ resultado, ...extra });

describe('numerosDoDia', () => {
  it('convocados = quantos nomes; compareceram = todos menos ausentes', () => {
    const n = numerosDoDia([c('ausente'), c('ausente'), c('aprovado'), c('r_restricao'), c('fora_perfil')]);
    expect(n).toMatchObject({ convocados: 5, ausentes: 2, compareceram: 3, desistiram: 0, contratados: 0 });
  });

  it('quem desistiu COMPARECEU — desistência é parte de quem veio (decisão de 23/09/2026)', () => {
    const n = numerosDoDia([c('desistiu', { motivo: 'Sem interesse na vaga' }), c('ausente'), c('aprovado')]);
    expect(n).toMatchObject({ convocados: 3, compareceram: 2, ausentes: 1, desistiram: 1 });
  });

  it('contratado conta pelo campo próprio, independente do resultado', () => {
    const n = numerosDoDia([c('aprovado', { contratado: 'sim' }), c('aprovado', { contratado: 'banco' }), c('aprovado', { contratado: 'nao' })]);
    expect(n.contratados).toBe(1);
  });

  it('motivos somam na mesma chave normalizada que o import da QUANTI usa', () => {
    const n = numerosDoDia([
      c('desistiu', { motivo: 'Recebeu uma proposta melhor / Conseguiu outro emprego' }),
      c('desistiu', { motivo: 'Recebeu uma proposta melhor / Conseguiu outro emprego' }),
      c('desistiu'),
    ]);
    // A chave é a do import (`normalizeKey` do cabeçalho), com as manias dela —
    // inclusive o espaço duplo que sobra onde havia a barra.
    expect(n.motivos).toEqual({ [normalizeKey('Recebeu uma proposta melhor / Conseguiu outro emprego')]: 2 });
  });

  it('dia com alguém ainda sem resultado fica AGENDADO — fora do funil até fechar', () => {
    // Um "convocado" pendente contaria como 0 presente e derrubaria a taxa por
    // algo que só não foi lançado ainda.
    expect(numerosDoDia([c('convocado'), c('aprovado')]).status).toBe('agendado');
    expect(numerosDoDia([c('ausente'), c('aprovado')]).status).toBe('realizado');
  });

  it('pendente é convocado, mas nem presente nem ausente', () => {
    expect(numerosDoDia([c('convocado'), c('ausente')])).toMatchObject({ convocados: 2, compareceram: 0, ausentes: 1 });
  });

  it('sem motivo nenhum, o campo vai vazio (e não some da gravação)', () => {
    expect(numerosDoDia([c('aprovado')]).motivos).toEqual({});
  });
});

import { nomesDoTexto } from '../components/ui/ListaDeNomes';

describe('nomesDoTexto (colar a lista da convocação)', () => {
  it('um nome por linha; linha vazia e espaço sobrando não viram candidato', () => {
    expect(nomesDoTexto('Ana  Souza\r\n\n  Bruno Lima \n')).toEqual(['Ana Souza', 'Bruno Lima']);
  });
});

import { comGravacoesRecentes, type GravacaoRecente } from './candidatos';

describe('comGravacoesRecentes (lançar resultados em sequência)', () => {
  type C = CandidatoDoDia & { id: string };
  const base: C[] = [{ id: 'a', resultado: 'convocado' }, { id: 'b', resultado: 'convocado' }];
  it('o 2º lançamento enxerga o 1º mesmo antes da escuta trazer (caso real: 1 ausente de 2, "agendada")', () => {
    const recentes = new Map<string, GravacaoRecente<C>>([['a', { selecaoId: 's', campos: { resultado: 'ausente' }, quando: 1000 }]]);
    // 2º: a escuta ainda mostra os dois "convocado"; grava "b" ausente por cima.
    recentes.set('b', { selecaoId: 's', campos: { resultado: 'ausente' }, quando: 1029 });
    const n = numerosDoDia(comGravacoesRecentes(base, recentes, 's', 1029));
    expect(n).toMatchObject({ ausentes: 2, status: 'realizado' });
  });
  it('removido sai; de outra seleção e vencido não entram', () => {
    const recentes = new Map<string, GravacaoRecente<C>>([
      ['a', { selecaoId: 's', campos: null, quando: 1000 }],
      ['b', { selecaoId: 'outra', campos: { resultado: 'ausente' }, quando: 1000 }],
      ['x', { selecaoId: 's', campos: { resultado: 'compareceu' }, quando: 0 }],
    ]);
    expect(comGravacoesRecentes(base, recentes, 's', 61_000).map(c => [c.id, c.resultado])).toEqual([['b', 'convocado']]);
  });
  it('candidato novo (ainda fora da escuta) entra', () => {
    const recentes = new Map<string, GravacaoRecente<C>>([['n', { selecaoId: 's', campos: { resultado: 'convocado' }, quando: 5 }]]);
    expect(comGravacoesRecentes(base, recentes, 's', 10).map(c => c.id)).toEqual(['a', 'b', 'n']);
  });
});

import { recalculoDaSelecao } from './candidatos';

describe('recalculoDaSelecao', () => {
  const lista = (...r: CandidatoDoDia['resultado'][]): CandidatoDoDia[] => r.map(resultado => ({ resultado }));
  it('importada com nome sem resultado: não recalcula (não vira "agendada" por corrigir um nome)', () => {
    expect(recalculoDaSelecao({ numerosPelaLista: true, importadoDe: 'planilha' }, lista('convocado', 'ausente'), true)).toBeNull();
  });
  it('importada com todos os resultados: recalcula (corrigir um resultado muda o número)', () => {
    expect(recalculoDaSelecao({ numerosPelaLista: true, importadoDe: 'planilha' }, lista('compareceu', 'ausente'), true)).toMatchObject({ compareceram: 1, ausentes: 1, status: 'realizado' });
  });
  it('lançada no sistema com pendente: recalcula e fica agendada, como antes', () => {
    expect(recalculoDaSelecao({ numerosPelaLista: true }, lista('convocado'), true)).toMatchObject({ status: 'agendado' });
  });
  it('números digitados que já tinham candidatos: não recalcula; primeira gravação desta aba liga', () => {
    expect(recalculoDaSelecao({}, lista('ausente'), true)).toBeNull();
    expect(recalculoDaSelecao({}, lista('ausente'), true, true)).toMatchObject({ ausentes: 1 });
    expect(recalculoDaSelecao({}, lista('ausente'), false)).toMatchObject({ ausentes: 1 });
  });
});

import { MOTIVOS_DESISTENCIA } from './candidatos';
import { dadosDoRelatorio } from './relatorioMensal';

describe('motivo "Horário da vaga" (pedido do RH, 04/11/2026)', () => {
  it('está na lista, soma nos números do dia e sai com acento no relatório', () => {
    expect(MOTIVOS_DESISTENCIA).toContain('Horário da vaga');
    const { motivos } = numerosDoDia([c('desistiu', { motivo: 'Horário da vaga' }), c('desistiu', { motivo: 'Horário da vaga' })]);
    expect(motivos).toEqual({ 'horario da vaga': 2 });
    const d = dadosDoRelatorio({ ano: 2026, mes: 9, hojeISO: '2026-10-05', comIntegracao: false, vagas: [], experiencias: [], integracoes: [], treinamentos: [],
      selecoes: [{ id: 's', data: '10/09/2026', cargo: 'ASG', sede: 'A', responsavel: '', origem: 'geral', convocados: 2, compareceram: 2, ausentes: 0, contratados: 0, desistiram: 2, motivos } as any] });
    expect(d.selecao.motivos).toEqual([{ name: 'Horário da vaga', total: 2 }]);
  });
});

import { MOTIVOS_NAO_CONTRATACAO } from './candidatos';
import { comMudanca } from '../components/CandidatosDoDia';

describe('motivo da não contratação (03/12/2026)', () => {
  it('conta "Não contratado" e soma os motivos na chave normalizada, separados da desistência', () => {
    const n = numerosDoDia([
      c('aprovado', { contratado: 'nao', motivoNaoContratado: 'Não passou nos testes' }),
      c('aprovado', { contratado: 'nao', motivoNaoContratado: 'Não passou nos testes' }),
      c('aprovado', { contratado: 'nao' }),
      c('desistiu', { contratado: 'nao', motivo: 'Horário da vaga', motivoNaoContratado: 'Vaga cancelada ou suspensa' }),
    ]);
    // Quem desistiu conta SÓ na desistência (Guilherme, 03/12/2026): o 4º fica de fora.
    expect(n.naoContratados).toBe(3);
    expect(n.motivosNaoContratacao).toEqual({ [normalizeKey('Não passou nos testes')]: 2 });
    expect(n.motivos).toEqual({ 'horario da vaga': 1 });
  });
  it('desistente marcado "Não contratado": a gravação limpa o motivo de não contratação', () => {
    const cand = { id: 'y', selecaoId: 's', data: '10/09/2026', nome: 'Bia', resultado: 'aprovado' as const, contratado: 'nao' as const, motivoNaoContratado: 'Não retornou o contato' };
    expect(comMudanca(cand, { resultado: 'desistiu' }).motivoNaoContratado).toBe('');
  });
  it('motivo de quem NÃO está "Não contratado" não conta (campo esquecido de antes)', () => {
    const n = numerosDoDia([c('aprovado', { contratado: 'sim', motivoNaoContratado: 'Não passou nos testes' })]);
    expect(n).toMatchObject({ naoContratados: 0, motivosNaoContratacao: {} });
  });
  it('a lista é a aprovada pelo Guilherme', () => {
    expect(MOTIVOS_NAO_CONTRATACAO).toHaveLength(9);
    expect(MOTIVOS_NAO_CONTRATACAO).toContain('Vaga preenchida por outro candidato');
  });
  it('a gravação limpa o motivo quando sai de "Não contratado", e o mantém enquanto fica', () => {
    const cand = { id: 'x', selecaoId: 's', data: '10/09/2026', nome: 'Ana', resultado: 'aprovado' as const, contratado: 'nao' as const, motivoNaoContratado: 'Não retornou o contato' };
    expect(comMudanca(cand, { observacao: 'ok' }).motivoNaoContratado).toBe('Não retornou o contato');
    expect(comMudanca(cand, { contratado: 'sim' }).motivoNaoContratado).toBe('');
  });
});

import { RESULTADOS } from './candidatos';
import { desistentesSemMotivo } from './pendenciasDoMes';
import { veio, presenca, saiuDoProcesso } from './funilCandidatos';

describe('sem interesse, sem retorno, trabalhando (07/12/2026)', () => {
  const base = { id: 'z', selecaoId: 's', data: '10/09/2026', nome: 'Caio' };

  it('ficam logo depois de "Ausente" na lista', () => {
    const ids = RESULTADOS.map(r => r.id);
    expect(ids.slice(ids.indexOf('ausente'), ids.indexOf('ausente') + 4)).toEqual(['ausente', 'sem_interesse', 'sem_retorno', 'trabalhando']);
  });

  it('os três contam como NÃO compareceu: somam em ausentes, nunca em compareceram nem em desistiram', () => {
    const n = numerosDoDia([c('sem_interesse'), c('sem_retorno'), c('trabalhando'), c('ausente'), c('aprovado'), c('desistiu')]);
    expect(n).toMatchObject({ convocados: 6, ausentes: 4, compareceram: 2, desistiram: 1, status: 'realizado' });
  });

  it('motivo do sem interesse conta em motivosSemInteresse, nunca em motivos (desistentesSemMotivo não mente)', () => {
    const n = numerosDoDia([
      c('sem_interesse', { motivo: 'Local de trabalho distante' }),
      c('sem_interesse', { motivo: 'Local de trabalho distante' }),
      c('sem_interesse'),
      c('desistiu', { motivo: 'Horário da vaga' }),
      c('desistiu'),
      c('sem_retorno', { motivo: 'Horário da vaga' }), // motivo esquecido em outro resultado: não conta em lugar nenhum
    ]);
    expect(n.motivos).toEqual({ 'horario da vaga': 1 });
    expect(n.motivosSemInteresse).toEqual({ [normalizeKey('Local de trabalho distante')]: 2 });
    expect(desistentesSemMotivo(n)).toBe(1);
  });

  it('o recálculo da seleção grava motivosSemInteresse (vazio também, para não ficar o antigo)', () => {
    expect(recalculoDaSelecao({}, [c('aprovado')], false)?.motivosSemInteresse).toEqual({});
  });

  it('comMudanca mantém o motivo para sem interesse e o limpa ao sair dele', () => {
    const cand = { ...base, resultado: 'sem_interesse' as const, motivo: 'Horário da vaga' };
    expect(comMudanca(cand, { observacao: 'ligou' }).motivo).toBe('Horário da vaga');
    expect(comMudanca({ ...base, resultado: 'desistiu' as const, motivo: 'Horário da vaga' }, { resultado: 'sem_interesse' }).motivo).toBe('Horário da vaga');
    expect(comMudanca(cand, { resultado: 'trabalhando' }).motivo).toBe('');
    expect(comMudanca(cand, { resultado: 'sem_retorno' }).motivo).toBe('');
  });

  it('comMudanca mantém os contatos em sem retorno e os limpa ao sair dele', () => {
    const cand = { ...base, resultado: 'sem_retorno' as const, contatos: ['WhatsApp', 'SMS'] };
    expect(comMudanca(cand, { observacao: 'x' }).contatos).toEqual(['WhatsApp', 'SMS']);
    expect(comMudanca(cand, { contatos: ['E-mail'] }).contatos).toEqual(['E-mail']);
    expect(comMudanca(cand, { resultado: 'compareceu' }).contatos).toEqual([]);
    // Sem o campo gravado, vai [] e não undefined (undefined some da gravação).
    expect(comMudanca({ ...base, resultado: 'aprovado' }, { observacao: 'x' }).contatos).toEqual([]);
    // Não reescreve a observação que o RH digitou.
    expect(comMudanca({ ...cand, observacao: 'tentou 2x' }, { contatos: ['SMS'] }).observacao).toBe('tentou 2x');
  });

  it('no funil da vaga: não vieram e saíram do processo', () => {
    for (const r of ['sem_interesse', 'sem_retorno', 'trabalhando'] as const) {
      expect(veio({ resultado: r })).toBe(false);
      expect(saiuDoProcesso({ resultado: r })).toBe(true);
    }
    expect(presenca([{ resultado: 'sem_retorno' }, { resultado: 'aprovado' }, { resultado: 'convocado' }]))
      .toEqual({ convocados: 3, compareceram: 1, ausentes: 1, semResultado: 1 });
  });
});

import { limparAoTrocarResultado, resultadoAoNaoVir } from './candidatos';

describe('troca de resultado pelo Kanban (auditoria de 07/12/2026)', () => {
  it('"Não veio" mantém o não-veio específico e só troca o resto por Ausente', () => {
    expect(resultadoAoNaoVir('sem_retorno')).toBe('sem_retorno');
    expect(resultadoAoNaoVir('trabalhando')).toBe('trabalhando');
    expect(resultadoAoNaoVir('sem_interesse')).toBe('sem_interesse');
    expect(resultadoAoNaoVir('compareceu')).toBe('ausente');
    expect(resultadoAoNaoVir('convocado')).toBe('ausente');
  });
  it('trocar o resultado limpa motivo e contatos como a tabela faz', () => {
    // Sem retorno → Veio: os contatos saem.
    // (`remarcadoPara: ''`: a data do Remarcado também sai, 11/12/2026.)
    expect(limparAoTrocarResultado({ resultado: 'compareceu' })).toEqual({ resultado: 'compareceu', motivo: '', contatos: [], remarcadoPara: '' });
    // Desistiu mantém o motivo que já houver (igual à tabela). O caso do auditor
    // — Sem interesse → Veio → Desistiu — limpa o motivo no "Veio", acima.
    expect(limparAoTrocarResultado({ resultado: 'desistiu' })).toEqual({ resultado: 'desistiu', contatos: [], remarcadoPara: '' });
    expect(limparAoTrocarResultado({ resultado: 'sem_retorno' })).toEqual({ resultado: 'sem_retorno', motivo: '', remarcadoPara: '' });
    // Sem troca de resultado (só etapa, vaga…): não mexe.
    expect(limparAoTrocarResultado({ etapa: 'testes' } as any)).toEqual({ etapa: 'testes' });
  });
});

import { foiRemarcado, rotuloRemarcado, naoCompareceu, temMotivo } from './candidatos';
import { opcoesDeResultado, dadosDaRemarcacao } from '../components/CandidatosDoDia';

describe('Remarcado (pedido do RH, 11/12/2026)', () => {
  it('sai de TODAS as contas do dia original — nem convocado, nem ausente, nem compareceu', () => {
    const n = numerosDoDia([c('remarcado'), c('remarcado', { contratado: 'sim' }), c('ausente'), c('aprovado'), c('desistiu')]);
    expect(n).toMatchObject({ convocados: 3, ausentes: 1, compareceram: 2, desistiram: 1, contratados: 0, naoContratados: 0 });
  });

  it('não deixa o dia pendente: com os outros lançados, o dia fecha', () => {
    expect(numerosDoDia([c('remarcado'), c('aprovado')]).status).toBe('realizado');
    expect(numerosDoDia([c('remarcado'), c('convocado')]).status).toBe('agendado');
  });

  it('não é "não compareceu" (não vira falta) nem pede motivo', () => {
    expect(naoCompareceu('remarcado')).toBe(false);
    expect(temMotivo('remarcado')).toBe(false);
    expect(foiRemarcado('remarcado')).toBe(true);
    expect(foiRemarcado('ausente')).toBe(false);
  });

  it('rótulo "Remarcado para dd/mm"', () => {
    expect(rotuloRemarcado('18/12/2026')).toBe('Remarcado para 18/12');
    expect(rotuloRemarcado('')).toBe('Remarcado');
  });

  it('limparAoTrocarResultado: a nova data só fica enquanto é Remarcado', () => {
    expect(limparAoTrocarResultado({ resultado: 'compareceu' })).toMatchObject({ remarcadoPara: '' });
    expect(limparAoTrocarResultado({ resultado: 'remarcado', remarcadoPara: '18/12/2026' })).toMatchObject({ remarcadoPara: '18/12/2026' });
    expect(limparAoTrocarResultado({ etapa: 'testes' } as any)).toEqual({ etapa: 'testes' });
  });

  const cand = { id: 'c1', selecaoId: 's1', data: '10/12/2026', nome: 'Ana', resultado: 'convocado', contratado: 'banco' } as const;

  it('a linha original grava "remarcado" com a data nova; a contratação vai para o dia novo', () => {
    expect(dadosDaRemarcacao(cand, '18/12/2026')).toMatchObject({ resultado: 'remarcado', remarcadoPara: '18/12/2026', contratado: '' });
  });

  it('sair de Remarcado pela tabela limpa a data (comMudanca)', () => {
    const remarcada = { ...cand, resultado: 'remarcado' as const, remarcadoPara: '18/12/2026' };
    expect(comMudanca(remarcada, { resultado: 'ausente' }).remarcadoPara).toBe('');
    expect(comMudanca(remarcada, { observacao: 'ligou' }).remarcadoPara).toBe('18/12/2026');
  });

  it('a lista de resultados: Remarcado só onde dá para remarcar; o remarcado mostra a data', () => {
    expect(opcoesDeResultado(cand, false).some(o => o.id === 'remarcado')).toBe(false);
    expect(opcoesDeResultado(cand, true).find(o => o.id === 'remarcado')?.rotulo).toBe('Remarcado');
    const remarcada = { ...cand, resultado: 'remarcado' as const, remarcadoPara: '18/12/2026' };
    // Mesmo sem poder remarcar, o valor gravado continua visível no select.
    expect(opcoesDeResultado(remarcada, false).find(o => o.id === 'remarcado')?.rotulo).toBe('Remarcado para 18/12');
  });
});
