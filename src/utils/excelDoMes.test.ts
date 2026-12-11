import { describe, it, expect } from 'vitest';
import { excelDoMes, selecoesDoExcel, pessoasNoExcel, type Celula } from './excelDoMes';
import type { Candidato, Selecao } from '../types';

const sel = (p: Partial<Selecao>) => ({ id: 's', data: '10/09/2026', cargo: 'ASG', sede: 'ALDEOTA', responsavel: '', origem: 'geral',
  convocados: 5, compareceram: 4, ausentes: 1, contratados: 0, desistiram: 0, numerosPelaLista: true, ...p }) as Selecao;
const cand = (p: Partial<Candidato>) => ({ id: Math.random().toString(36), selecaoId: 's', data: '10/09/2026', nome: 'X', resultado: 'aprovado', ...p }) as Candidato;
const valores = (linha: Celula[]) => linha.map(c => c.value);
/** As linhas da tabela que começa com o cabeçalho `titulo`, até a linha vazia. */
const bloco = (dados: Celula[][], titulo: string) => {
  const i = dados.findIndex(l => l[0]?.value === titulo);
  const fim = dados.findIndex((l, j) => j > i && l.length === 0);
  return dados.slice(i, fim === -1 ? undefined : fim).map(valores);
};

describe('selecoesDoExcel (de quais seleções se leem os candidatos)', () => {
  it('só as realizadas do mês — aceita data com hora e dia sem zero (o candidato pode não ter dataISO)', () => {
    const s = [
      sel({ id: 'a', data: '10/09/2026' }),
      sel({ id: 'b', data: '1/09/2026' }),
      sel({ id: 'c', data: '20/09/2026 08:00' }),
      sel({ id: 'ag', status: 'agendado' }),
      sel({ id: 'out', data: '10/08/2026' }),
    ];
    expect(selecoesDoExcel(s, 2026, 9).map(x => x.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('pessoasNoExcel (o número que vai para o registro do download)', () => {
  it('conta as linhas da aba Pessoas; mês vazio dá 0, não 1', () => {
    const cheio = excelDoMes({ ano: 2026, mes: 9, unidade: 'Colégio', selecoes: [sel({ id: 'a' })], vagasConcluidas: 0,
      candidatos: [cand({ selecaoId: 'a', contratado: 'nao' }), cand({ selecaoId: 'a', resultado: 'desistiu' }), cand({ selecaoId: 'a', contratado: 'sim' })] });
    expect(pessoasNoExcel(cheio)).toBe(2);
    const vazio = excelDoMes({ ano: 2026, mes: 9, unidade: 'Colégio', selecoes: [sel({ id: 'a' })], candidatos: [], vagasConcluidas: 0 });
    expect(pessoasNoExcel(vazio)).toBe(0);
  });
});

describe('excelDoMes', () => {
  const selecoes = [
    sel({ id: 'a', cargo: 'ASG', sede: 'ALDEOTA', contratados: 2, desistiram: 2, motivos: { 'horario da vaga': 1 } }),
    sel({ id: 'b', cargo: 'Recepcionista', sede: 'SUL', data: '20/09/2026', contratados: 1, desistiram: 0 }),
    sel({ id: 'ag', cargo: 'ASG', status: 'agendado', desistiram: 1 }),          // agendada: fora, como no PDF
    sel({ id: 'out', data: '10/08/2026', contratados: 9 }),                       // outro mês
  ];
  const candidatos = [
    cand({ selecaoId: 'a', nome: 'Bruna', contratado: 'nao', motivoNaoContratado: 'Não passou nos testes' }),
    cand({ selecaoId: 'a', nome: 'Ana', contratado: 'nao' }),
    cand({ selecaoId: 'a', nome: 'Caio', resultado: 'desistiu', motivo: 'Horário da vaga' }),
    cand({ selecaoId: 'a', nome: 'Davi', resultado: 'desistiu' }),
    cand({ selecaoId: 'a', nome: 'Edu', contratado: 'sim' }),                     // contratado: não vai para Pessoas
    cand({ selecaoId: 'b', nome: 'Fabi', data: '20/09/2026', contratado: 'nao', motivoNaoContratado: 'Motivo antigo fora da lista' }),
    cand({ selecaoId: 'ag', nome: 'Gil', contratado: 'nao' }),                    // seleção agendada
    cand({ selecaoId: 'outra-unidade', nome: 'Hugo', contratado: 'nao' }),       // seleção fora do recorte
  ];
  const [resumo, pessoas] = excelDoMes({ ano: 2026, mes: 9, unidade: 'Universidade', selecoes, candidatos, vagasConcluidas: 7 });

  it('duas abas, com os nomes combinados', () => {
    expect([resumo.sheet, pessoas.sheet]).toEqual(['Resumo do mês', 'Pessoas']);
  });

  it('resumo por sede e por cargo: só as seleções realizadas do mês; não contratados vêm da lista de nomes', () => {
    expect(valores(resumo.data[0])).toEqual(['Seleções de setembro de 2026 — Universidade']);
    expect(valores(resumo.data[2])).toEqual(['Vagas concluídas no mês (o "contratados" do PDF)', 7]);
    expect(bloco(resumo.data, 'Sede')).toEqual([
      ['Sede', 'Seleções', 'Contratados', 'Não contratados', 'Desistências'],
      ['ALDEOTA', 1, 2, 2, 2],
      ['SUL', 1, 1, 1, 0],
      ['Total', 2, 3, 3, 2],
    ]);
    expect(bloco(resumo.data, 'Cargo')).toEqual([
      ['Cargo', 'Seleções', 'Contratados', 'Não contratados', 'Desistências'],
      ['ASG', 1, 2, 2, 2],
      ['Recepcionista', 1, 1, 1, 0],
      ['Total', 2, 3, 3, 2],
    ]);
  });

  it('motivos: da lista na grafia dela, o de fora como foi escrito, e quem ficou sem motivo', () => {
    expect(bloco(resumo.data, 'Motivo da não contratação')).toEqual([
      ['Motivo da não contratação', 'Quantidade'],
      ['Motivo antigo fora da lista', 1],
      ['Não passou nos testes', 1],
      ['Sem motivo informado', 1],
      ['Total', 3],
    ]);
    // Desistências pelos números da seleção, como o PDF (2 desistiram, 1 com motivo).
    expect(bloco(resumo.data, 'Motivo da desistência')).toEqual([
      ['Motivo da desistência', 'Quantidade'],
      ['Horário da vaga', 1],
      ['Sem motivo informado', 1],
      ['Total', 2],
    ]);
  });

  it('pessoas: uma linha por não contratado ou desistente, por data, cargo e nome', () => {
    expect(pessoas.data.map(valores)).toEqual([
      CABECALHO_PESSOAS,
      ['10/09/2026', 'Ana', 'ASG', 'ALDEOTA', 'Aprovado', 'Não contratado', null, 'Sem motivo informado', null, null],
      ['10/09/2026', 'Bruna', 'ASG', 'ALDEOTA', 'Aprovado', 'Não contratado', null, 'Não passou nos testes', null, null],
      ['10/09/2026', 'Caio', 'ASG', 'ALDEOTA', 'Desistiu', null, 'Horário da vaga', null, null, null],
      ['10/09/2026', 'Davi', 'ASG', 'ALDEOTA', 'Desistiu', null, 'Sem motivo informado', null, null, null],
      ['20/09/2026', 'Fabi', 'Recepcionista', 'SUL', 'Aprovado', 'Não contratado', null, 'Motivo antigo fora da lista', null, null],
    ]);
  });

  it('mês sem ninguém: as abas saem, com o aviso no lugar das linhas', () => {
    const [r, p] = excelDoMes({ ano: 2026, mes: 9, unidade: 'Colégio', selecoes: [], candidatos: [], vagasConcluidas: 0 });
    expect(bloco(r.data, 'Motivo da não contratação')).toEqual([['Motivo da não contratação', 'Quantidade'], ['Nenhum no mês', 0], ['Total', 0]]);
    expect(bloco(r.data, 'Não veio (conta como ausente)')).toEqual([
      ['Não veio (conta como ausente)', 'Quantidade'], ['Sem interesse na vaga', 0], ['Sem retorno', 0], ['Trabalhando atualmente', 0], ['Total', 0],
    ]);
    expect(p.data.map(valores)).toEqual([
      CABECALHO_PESSOAS,
      ['Nenhum candidato não contratado, desistente, sem interesse, sem retorno ou trabalhando neste mês.'],
    ]);
  });
});

const CABECALHO_PESSOAS = ['Data', 'Nome', 'Cargo', 'Sede', 'Resultado', 'Contratação', 'Motivo da desistência', 'Motivo da não contratação',
  'Motivo da falta de interesse', 'Contatos tentados (sem retorno)'];

describe('excelDoMes — sem interesse, sem retorno, trabalhando (07/12/2026)', () => {
  const selecoes = [sel({ id: 'a', desistiram: 1, motivos: { 'horario da vaga': 1 } })];
  const candidatos = [
    cand({ selecaoId: 'a', nome: 'Ana', resultado: 'sem_interesse', motivo: 'local de trabalho distante' }), // grafia da lista
    cand({ selecaoId: 'a', nome: 'Bia', resultado: 'sem_interesse', motivo: 'Local de trabalho distante' }),
    cand({ selecaoId: 'a', nome: 'Caio', resultado: 'sem_interesse' }),
    cand({ selecaoId: 'a', nome: 'Davi', resultado: 'sem_retorno', contatos: ['WhatsApp', 'Ligação'] }),
    cand({ selecaoId: 'a', nome: 'Edu', resultado: 'sem_retorno' }),
    cand({ selecaoId: 'a', nome: 'Fabi', resultado: 'trabalhando' }),
    cand({ selecaoId: 'a', nome: 'Gil', resultado: 'desistiu', motivo: 'Horário da vaga' }),
    cand({ selecaoId: 'a', nome: 'Hugo', resultado: 'ausente' }),                 // ausente comum: fora da aba Pessoas, como antes
  ];
  const [resumo, pessoas] = excelDoMes({ ano: 2026, mes: 9, unidade: 'Colégio', selecoes, candidatos, vagasConcluidas: 0 });

  it('resumo: contagem dos três e os motivos do sem interesse num bloco próprio, sem mexer no da desistência', () => {
    expect(bloco(resumo.data, 'Não veio (conta como ausente)')).toEqual([
      ['Não veio (conta como ausente)', 'Quantidade'],
      ['Sem interesse na vaga', 3], ['Sem retorno', 2], ['Trabalhando atualmente', 1], ['Total', 6],
    ]);
    expect(bloco(resumo.data, 'Motivo da falta de interesse na vaga')).toEqual([
      ['Motivo da falta de interesse na vaga', 'Quantidade'],
      ['Local de trabalho distante', 2],
      ['Sem motivo informado', 1],
      ['Total', 3],
    ]);
    expect(bloco(resumo.data, 'Motivo da desistência')).toEqual([
      ['Motivo da desistência', 'Quantidade'], ['Horário da vaga', 1], ['Total', 1],
    ]);
  });

  it('pessoas: os três entram, com o motivo (sem interesse) e os contatos (sem retorno) em colunas', () => {
    expect(pessoas.data.map(valores)).toEqual([
      CABECALHO_PESSOAS,
      ['10/09/2026', 'Ana', 'ASG', 'ALDEOTA', 'Sem interesse na vaga', null, null, null, 'local de trabalho distante', null],
      ['10/09/2026', 'Bia', 'ASG', 'ALDEOTA', 'Sem interesse na vaga', null, null, null, 'Local de trabalho distante', null],
      ['10/09/2026', 'Caio', 'ASG', 'ALDEOTA', 'Sem interesse na vaga', null, null, null, 'Sem motivo informado', null],
      ['10/09/2026', 'Davi', 'ASG', 'ALDEOTA', 'Sem retorno', null, null, null, null, 'WhatsApp, Ligação'],
      ['10/09/2026', 'Edu', 'ASG', 'ALDEOTA', 'Sem retorno', null, null, null, null, 'Nenhum marcado'],
      ['10/09/2026', 'Fabi', 'ASG', 'ALDEOTA', 'Trabalhando atualmente', null, null, null, null, null],
      ['10/09/2026', 'Gil', 'ASG', 'ALDEOTA', 'Desistiu', null, 'Horário da vaga', null, null, null],
    ]);
    expect(pessoasNoExcel([resumo, pessoas])).toBe(7);
  });

  it('só String e Number nas células (o write-excel-file não aceita outro tipo)', () => {
    for (const aba of [resumo, pessoas]) for (const l of aba.data) for (const c of l) expect([String, Number]).toContain(c.type);
  });
});

describe('Remarcado no Excel do mês (11/12/2026)', () => {
  const [resumo, pessoas] = excelDoMes({ ano: 2026, mes: 9, unidade: 'Colégio', selecoes: [sel({ id: 'a' })], vagasConcluidas: 0, candidatos: [
    // Remarcado mesmo com "Não contratado" esquecido: não é não contratado, nem "não veio".
    cand({ selecaoId: 'a', nome: 'Rita', resultado: 'remarcado', remarcadoPara: '18/09/2026', contratado: 'nao' }),
    cand({ selecaoId: 'a', nome: 'Sol', resultado: 'sem_retorno' }),
  ] });

  it('não entra em "Não veio" nem no total', () => {
    expect(bloco(resumo.data, 'Não veio (conta como ausente)')).toEqual([
      ['Não veio (conta como ausente)', 'Quantidade'], ['Sem interesse na vaga', 0], ['Sem retorno', 1], ['Trabalhando atualmente', 0], ['Total', 1],
    ]);
  });

  it('não vai para a aba Pessoas nem para os não contratados', () => {
    expect(pessoas.data.slice(1).map(l => l[1].value)).toEqual(['Sol']);
    expect(bloco(resumo.data, 'Sede')).toContainEqual(['Total', 1, 0, 0, 0]);
  });
});
