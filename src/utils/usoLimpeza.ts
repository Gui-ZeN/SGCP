/**
 * Registro de uso (18/11/2026): o que sai da tela vira texto LIMPO antes de ir
 * para o banco. Decisão do Guilherme: nada do que se digita é guardado — e o
 * que a tela mostra também carrega dado pessoal (nome do candidato no botão,
 * ?pessoa=Nome na rota, telefone numa mensagem de erro).
 */

/** Rota sem os valores: "#/experiencia?pessoa=Maria" → "#/experiencia?pessoa=…". */
export function rotaSemValores(hash: string): string {
  const [caminho, busca] = String(hash || '').split('?');
  if (!busca) return caminho || '#/';
  const chaves = busca.split('&').map(par => par.split('=')[0]).filter(Boolean);
  return `${caminho}?${chaves.map(c => `${c}=…`).join('&')}`;
}

/**
 * Ações que um botão DENTRO de uma linha de tabela/lista pode dizer. Fora
 * desta lista, o texto da linha é o dado dela (até um primeiro nome sozinho,
 * "Joana", no botão da entrevista de desligamento — revisão de 18/11/2026).
 */
const ACOES_DE_LINHA = new Set(['Editar', 'Excluir', 'Remover', 'Ver', 'Abrir', 'Marcar', 'Desmarcar', 'Salvar', 'Concluir', 'Desfazer', 'Detalhes', 'Fechar', 'Cancelar', 'Confirmar', 'Duplicar', 'Arquivar', 'Pausar', 'Retomar', 'Copiar', 'Reabrir', 'Lançar']);

/** Rótulo do clique: na linha, só ação conhecida; fora dela, o texto visível limpo. */
export function rotuloDoClique(textoVisivel: string, naLinha: boolean): string {
  const t = String(textoVisivel || '').replace(/\s+/g, ' ').trim();
  if (naLinha) return ACOES_DE_LINHA.has(t) ? t : '(item da lista)';
  return semDadoPessoal(t);
}

/** Campo escolhido: na linha (checkbox de presença com o nome), nada do rótulo. */
export function rotuloDaEscolha(rotuloDoCampo: string, naLinha: boolean): string {
  return naLinha ? '(item da lista)' : semDadoPessoal(rotuloDoCampo, 30);
}

/** Janela: só o rótulo declarado (`data-uso` do Modal); sem ele, "janela". */
export function tituloDaJanela(dataUso: string | null | undefined): string {
  return dataUso ? semDadoPessoal(dataUso, 60) : 'janela';
}

/**
 * Texto de botão, janela ou erro, sem dado pessoal: e-mail, números longos
 * (telefone, CPF, matrícula) e sequências de Palavras Com Inicial Maiúscula
 * (nome de gente: "Maria da Silva") — "Nova seleção" passa, "Ver Candidatos"
 * vira "[nome]", e tudo bem: melhor perder um rótulo que guardar um nome.
 */
export function semDadoPessoal(texto: string, max = 40): string {
  const limpo = String(texto || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\(?\d[\d\s().\/-]{4,}\d/g, '[número]')
    .replace(/\p{Lu}\p{Ll}+(?:\s+(?:d[aeo]s?\s+|e\s+)?\p{Lu}\p{Ll}+)+/gu, '[nome]')
    // Nome em caixa alta, como o RH costuma digitar: "MARIA DA SILVA".
    .replace(/\p{Lu}{2,}(?:\s+(?:D[AEO]S?\s+|E\s+)?\p{Lu}{2,})+/gu, '[nome]');
  return limpo.length > max ? limpo.slice(0, max - 1) + '…' : limpo;
}
