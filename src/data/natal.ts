/**
 * Natal / fim de ano — enfeite sazonal do SGPC (03/12/2026).
 *
 * Uma mensagem só, de agradecimento à equipe do RH: sem nome de ninguém e sem
 * promessa (folga, recesso, bônus) — quem promete é a diretoria, não o sistema.
 * Vale de dezembro ao Dia de Reis, então não fala "este ano" (em janeiro já
 * seria o ano passado). Trocar o texto é só editar as duas constantes.
 */
export const MENSAGEM_NATAL = 'Obrigado pelo cuidado com cada pessoa que passou por aqui.';
export const ASSINATURA_NATAL = 'Boas festas · um bom Natal e um feliz Ano-Novo à equipe do RH';

/** De 1º de dezembro a 6 de janeiro (Dia de Reis) o enfeite liga sozinho. */
export function ehNatal(hoje: Date = new Date()): boolean {
  return hoje.getMonth() === 11 || (hoje.getMonth() === 0 && hoje.getDate() <= 6);
}
