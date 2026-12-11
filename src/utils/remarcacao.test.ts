import { describe, it, expect } from 'vitest';
import type { Selecao } from '../types';
import { erroDaNovaData, selecaoDestino, novaSelecaoDaRemarcacao, jaConvocadaNoDestino, brDeIso, isoDeBR } from './remarcacao';

const sel = (p: Partial<Selecao>) => ({
  id: 's', data: '10/12/2026', cargo: 'ASG', sede: 'ALDEOTA', responsavel: 'Rita', origem: 'geral',
  convocados: 3, compareceram: 0, ausentes: 0, desistiram: 0, contratados: 0, status: 'agendado', ...p,
}) as Selecao;

describe('erroDaNovaData', () => {
  const hoje = '2026-12-11';
  it('aceita hoje e dias à frente', () => {
    expect(erroDaNovaData('2026-12-11', '10/12/2026', hoje)).toBeNull();
    expect(erroDaNovaData('2026-12-18', '10/12/2026', hoje)).toBeNull();
  });
  it('recusa data passada, o mesmo dia da seleção e vazio', () => {
    expect(erroDaNovaData('2026-12-10', '05/12/2026', hoje)).toMatch(/já passou/);
    expect(erroDaNovaData('2026-12-15', '15/12/2026', hoje)).toMatch(/mesmo dia/);
    expect(erroDaNovaData('', '10/12/2026', hoje)).toMatch(/Escolha/);
  });
  it('converte entre os formatos', () => {
    expect(brDeIso('2026-12-18')).toBe('18/12/2026');
    expect(isoDeBR('18/12/2026')).toBe('2026-12-18');
  });
});

describe('selecaoDestino (achar a seleção do dia novo)', () => {
  it('com vagas: a do dia novo precisa atender TODAS as vagas da original', () => {
    const origem = sel({ id: 'o', vagaIds: ['v1', 'v2'] });
    const lista = [
      origem,
      sel({ id: 'parte', data: '18/12/2026', vagaIds: ['v1'] }),
      sel({ id: 'todas', data: '18/12/2026', vagaIds: ['v2', 'v1', 'v3'] }),
      sel({ id: 'outro-dia', data: '19/12/2026', vagaIds: ['v1', 'v2'] }),
    ];
    expect(selecaoDestino(lista, origem, '18/12/2026')?.id).toBe('todas');
  });

  it('com vagas: cargo e sede iguais não bastam se a vaga é outra', () => {
    const origem = sel({ id: 'o', vagaIds: ['v1'] });
    expect(selecaoDestino([origem, sel({ id: 'x', data: '18/12/2026', vagaIds: ['v9'] })], origem, '18/12/2026')).toBeUndefined();
  });

  it('sem vagas: mesmo cargo + sede + origem, sem ligar para acento e caixa', () => {
    const origem = sel({ id: 'o', cargo: 'Professor(a) de Matemática', sede: 'Dionísio Torres', origem: 'pedagogico' });
    const lista = [
      origem,
      sel({ id: 'geral', data: '18/12/2026', cargo: 'Professor(a) de Matemática', sede: 'Dionísio Torres', origem: 'geral' }),
      sel({ id: 'outra-sede', data: '18/12/2026', cargo: 'Professor(a) de Matemática', sede: 'Aldeota', origem: 'pedagogico' }),
      sel({ id: 'certa', data: '18/12/2026', cargo: 'PROFESSOR(A) DE MATEMATICA', sede: 'dionisio torres', origem: 'pedagogico' }),
    ];
    expect(selecaoDestino(lista, origem, '18/12/2026')?.id).toBe('certa');
  });

  it('mais de uma: prefere a agendada', () => {
    const origem = sel({ id: 'o' });
    const lista = [sel({ id: 'feita', data: '18/12/2026', status: 'realizado' }), sel({ id: 'agendada', data: '18/12/2026' })];
    expect(selecaoDestino(lista, origem, '18/12/2026')?.id).toBe('agendada');
  });

  it('nenhuma no dia: undefined (aí a seleção é criada)', () => {
    expect(selecaoDestino([sel({ id: 'o' })], sel({ id: 'o' }), '18/12/2026')).toBeUndefined();
  });
});

describe('novaSelecaoDaRemarcacao (criar a seleção do dia novo)', () => {
  it('copia cargo, sede, vagas, origem, setor, gestor e responsável; nasce agendada, sem números da original', () => {
    const origem = sel({
      id: 'o', escopo: 'colegio', setor: 'Limpeza', gestor: 'Caio', responsavel: 'Rita', vagaIds: ['v1'], vagaCodigos: [12],
      convocados: 20, compareceram: 15, ausentes: 5, desistiram: 2, contratados: 3, status: 'realizado', numerosPelaLista: true, importadoDe: 'planilha',
    });
    const nova = novaSelecaoDaRemarcacao(origem, '18/12/2026');
    expect(nova).toEqual({
      data: '18/12/2026', cargo: 'ASG', sede: 'ALDEOTA', origem: 'geral', setor: 'Limpeza', gestor: 'Caio', responsavel: 'Rita',
      vagaIds: ['v1'], vagaCodigos: [12], escopo: 'colegio',
      convocados: 1, compareceram: 0, ausentes: 0, desistiram: 0, contratados: 0, status: 'agendado',
    });
    expect('id' in nova).toBe(false);
  });
});

describe('jaConvocadaNoDestino (não duplicar no 2º clique)', () => {
  it('telefones dos dois lados decidem', () => {
    expect(jaConvocadaNoDestino([{ nome: 'Ana Lima', telefone: '85999991234' }], { nome: 'Ana Lima', telefone: '85988887777' })).toBe('nao');
    expect(jaConvocadaNoDestino([{ nome: 'Ana  Lima', telefone: '85999991234' }], { nome: 'ANA LIMA', telefone: '(85) 99999-1234' })).toBe('mesma');
    expect(jaConvocadaNoDestino([{ nome: 'Bia' }], { nome: 'Ana' })).toBe('nao');
  });
});

// ── auditoria de 11/12/2026 ──────────────────────────────────────────────────
import { recusaDoDestino, selecoesConhecidas, extrasDaRemarcacao, aindaNaoVistas } from './remarcacao';
import { novosConvocados } from './bancoCandidatos';
import { contaComoRealizada, funilDaVaga } from './selecao';
import { funilSelecao } from './indicadores';
import { selecoesDoExcel } from './excelDoMes';
import { dadosDoRelatorio } from './relatorioMensal';

describe('1. dia em que todos foram remarcados não aconteceu', () => {
  // Números da lista com 0 convocados: o que numerosDoDia grava quando todos são "remarcado".
  const vazio = sel({ id: 'vazio', data: '10/09/2026', status: 'realizado', numerosPelaLista: true, convocados: 0, vagaIds: ['v1'] });
  const feito = sel({ id: 'feito', data: '11/09/2026', status: 'realizado', numerosPelaLista: true, convocados: 4, compareceram: 3, ausentes: 1, vagaIds: ['v1'] });

  it('contaComoRealizada: fora; importado com 0 digitado (sem lista) e agendado continuam como eram', () => {
    expect(contaComoRealizada(vazio)).toBe(false);
    expect(contaComoRealizada(feito)).toBe(true);
    expect(contaComoRealizada(sel({ status: 'realizado', convocados: 0 }))).toBe(true);
    expect(contaComoRealizada(sel({ status: 'agendado' }))).toBe(false);
  });

  it('não soma dia de seleção nos Indicadores, no Excel, no relatório nem no funil da vaga', () => {
    expect(funilSelecao([vazio, feito]).eventos).toBe(1);
    expect(selecoesDoExcel([vazio, feito], 2026, 9).map(s => s.id)).toEqual(['feito']);
    expect(funilDaVaga([vazio, feito], { id: 'v1' }).selecoes).toBe(1);
    const d = dadosDoRelatorio({ ano: 2026, mes: 9, hojeISO: '2026-10-05', comIntegracao: false, vagas: [], experiencias: [], integracoes: [], treinamentos: [],
      selecoes: [vazio, { ...vazio, id: 'v2', cargo: 'Porteiro' }] });
    expect(d.selecao.cargos).toEqual([]); // nenhuma linha zerada
  });
});

describe('2. destino com números digitados e sem nomes', () => {
  it('recusa com a mensagem combinada', () => {
    expect(recusaDoDestino(sel({ data: '15/12/2026', convocados: 8 }), []))
      .toBe('A seleção de 15/12 tem números lançados sem nomes. Lance os nomes nela antes, ou escolha outra data.');
  });
  it('aceita: números pela lista, já com nomes (importada) ou sem número nenhum', () => {
    expect(recusaDoDestino(sel({ convocados: 8, numerosPelaLista: true }), [])).toBeNull();
    expect(recusaDoDestino(sel({ convocados: 8 }), [{}])).toBeNull();
    expect(recusaDoDestino(sel({ convocados: 0 }), [])).toBeNull();
  });
});

describe('3. homônimo no destino', () => {
  it('mesmo nome, só um com telefone: dúvida (não inclui nem marca)', () => {
    expect(jaConvocadaNoDestino([{ nome: 'Ana Lima' }], { nome: 'Ana Lima', telefone: '85999991234' })).toBe('duvida');
    expect(jaConvocadaNoDestino([{ nome: 'Ana Lima', telefone: '85999991234' }], { nome: 'Ana Lima' })).toBe('duvida');
  });
  it('mesmo nome, nenhum com telefone: conta como ela, mas pelo nome (avisa)', () => {
    expect(jaConvocadaNoDestino([{ nome: 'Ána  Lima' }], { nome: 'ana lima' })).toBe('nome');
  });
});

describe('4. a contratação vai para o dia novo', () => {
  it('extras levam telefone, vaga e Contratado/Banco; "Não contratado" fica no dia original', () => {
    expect(extrasDaRemarcacao({ telefone: '85999991234', vagaId: 'v1', contratado: 'sim', motivoNaoContratado: 'x' }))
      .toEqual({ telefone: '85999991234', vagaId: 'v1', contratado: 'sim' });
    expect(extrasDaRemarcacao({ contratado: 'nao', motivoNaoContratado: 'Não passou nos testes' }))
      .toEqual({});
    expect(extrasDaRemarcacao({ contratado: 'banco' })).toEqual({ contratado: 'banco' });
  });
  it('o candidato do dia novo nasce convocado e COM a contratação (o padrão do convocado não a apaga)', () => {
    const [c] = novosConvocados(['Ana Lima'], { contratado: 'banco', vagaId: 'v1' });
    expect(c).toMatchObject({ nome: 'Ana Lima', resultado: 'convocado', contratado: 'banco', vagaId: 'v1' });
    expect(novosConvocados(['Bia'])[0].contratado).toBe('');
  });
});

describe('5. duas remarcações seguidas para um dia sem seleção', () => {
  it('a 2ª acha a seleção que a 1ª criou, mesmo antes de a escuta trazê-la', () => {
    const origem = sel({ id: 'o', vagaIds: ['v1'] });
    const criada = { ...novaSelecaoDaRemarcacao(origem, '18/12/2026'), id: 'nova', numerosPelaLista: true } as Selecao;
    expect(selecaoDestino([origem], origem, '18/12/2026')).toBeUndefined(); // o que a tela ainda mostra
    expect(selecaoDestino(selecoesConhecidas([origem], [criada]), origem, '18/12/2026')?.id).toBe('nova');
  });
  it('a criada que a escuta já trouxe e depois sumiu (excluída) não volta como destino', () => {
    const origem = sel({ id: 'o', vagaIds: ['v1'] });
    const criada = { ...novaSelecaoDaRemarcacao(origem, '18/12/2026'), id: 'nova', numerosPelaLista: true } as Selecao;
    let criadas = aindaNaoVistas([criada], [origem, criada]); // a escuta trouxe
    expect(criadas).toEqual([]);
    criadas = aindaNaoVistas(criadas, [origem]); // alguém excluiu
    expect(selecaoDestino(selecoesConhecidas([origem], criadas), origem, '18/12/2026')).toBeUndefined();
  });
  it('quando a escuta traz, não duplica', () => {
    const a = sel({ id: 'a' });
    expect(selecoesConhecidas([a], [a]).map(s => s.id)).toEqual(['a']);
  });
});
