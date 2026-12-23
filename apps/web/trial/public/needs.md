### 1. Inscrire Tickleaf chez Microsoft

Sans cette inscription, le bouton d’import reste caché.

1. Dans Microsoft Entra, crée une inscription d’application pour les comptes personnels.
2. Ajoute une adresse de redirection de type application monopage : `<ton site>/microsoft-signin.html`
3. Mets « Autoriser les flux clients publics » sur Oui.
4. Ajoute l’autorisation déléguée `Tasks.Read`. Ne crée aucun secret.
5. Mets l’identifiant client dans la variable GitHub `MICROSOFT_CLIENT_ID` du dépôt.

### 2. Deux comptes de test

Il me faut deux comptes Microsoft personnels qui partagent une liste To Do. L’import n’a encore jamais rencontré le vrai Microsoft.

### 3. Un compte développeur Apple

Il coûte 99 USD par an et permet de mettre l’application sur TestFlight.

### 4. Une décision sur le nom

Une autre application de tâches s’appelle déjà Tickleaf. Choisis le nom avant de créer une fiche dans un magasin d’applications.
