/* Caixa de mensagens do jogo */

export const INBOX = [
  {
    id: 'welcome', icon: 'rocket', tag: 'Sistema', title: 'Bem-vindo à Space Farm!',
    body: 'Comandante, sua ilha flutuante está pronta. Toque em um terreno vazio para plantar sua primeira semente. Regue as plantas para acelerar o crescimento e colha quando brilharem em dourado!',
  },
  {
    id: 'tip_evolve', icon: 'upgrade', tag: 'Dica', title: 'Evolua sua ilha',
    body: 'Use o botão EVOLUIR para expandir a ilha de 3×3 (9 terrenos) até 7×5 (35 terrenos). Cada evolução deixa sua fazenda maior e mais bonita. Junte moedas, ligas e cristais para isso.',
  },
  {
    id: 'tip_world', icon: 'globe', tag: 'Dica', title: 'Novos mundos esperam por você',
    body: 'No botão MUNDO você desbloqueia ilhas únicas: Forja Vulcânica, Geleira Nébula, Base Lunar e muito mais. Cada uma tem bônus próprios de crescimento e colheita.',
  },
  {
    id: 'tip_missions', icon: 'missions', tag: 'Dica', title: 'Missões diárias renovam todo dia',
    body: 'Complete missões diárias para ganhar moedas, gemas e XP. As missões permanentes ficam disponíveis para sempre e dão recompensas ainda maiores.',
  },
  {
    id: 'tip_offline', icon: 'clock', tag: 'Sistema', title: 'Sua fazenda cresce offline',
    body: 'As plantas continuam crescendo mesmo com o jogo fechado. Volte sempre que puder para colher tudo e não perder nenhuma colheita.',
  },
  {
    id: 'tip_market', icon: 'store', tag: 'Dica', title: 'Mercado Estelar',
    body: 'No Mercado você vende materiais que sobram das colheitas por moedas e compra materiais raros com gemas para acelerar suas evoluções.',
  },
];

export function unreadCount(state) {
  const read = state?.messages?.read || [];
  return INBOX.filter((m) => !read.includes(m.id)).length;
}
