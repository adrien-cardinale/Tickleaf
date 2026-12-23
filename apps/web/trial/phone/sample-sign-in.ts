import "./sample-sign-in.css"

const PAGE = `
  <p class="sample-tag">Écran de démonstration</p>
  <h1>Ici s’ouvrira la page de Microsoft</h1>
  <p>Léa y choisirait son compte et accepterait que Tickleaf lise ses tâches.</p>
  <p>Dans cette démo, aucun compte n’est demandé : ses listes sont inventées et déjà prêtes.</p>
  <button type="button" data-answer="yes">Continuer avec les listes de Léa</button>
  <button type="button" data-answer="no">Annuler</button>
`

/** Takes the place of the window of Microsoft. It asks for nothing and does not look like it. */
export function askSampleAccount(onAnswer: (isAccepted: boolean) => void): { close(): void } {
  const sheet = document.createElement("div")
  sheet.className = "sample-sign-in"
  sheet.setAttribute("role", "dialog")
  sheet.setAttribute("aria-label", "Connexion simulée")
  sheet.innerHTML = PAGE
  sheet.addEventListener("click", ({ target }) => {
    const answer = target instanceof HTMLElement ? target.dataset.answer : undefined
    if (answer) onAnswer(answer === "yes")
  })
  document.body.append(sheet)
  sheet.querySelector("button")?.focus()
  return { close: () => sheet.remove() }
}
