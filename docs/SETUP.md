# Installatie

Alles hieronder is eenmalig. Plak **nooit** sleutels in chats, issues of code: alleen in de genoemde secret-vensters.

## 1. Lokaal draaien
```bash
npm ci
cp .env.example .env
npm run dev
```
Camera in de browser werkt alleen via https. `vite-plugin-basic-ssl` regelt dat lokaal (je browser waarschuwt voor het certificaat).

## 2. Een eigen Supabase-project (lege database)
1. Maak een project aan op supabase.com **in je eigen account**. Kies een sterke databasewachtwoord en bewaar die in een wachtwoordmanager. De database staat in de regio die je bij het aanmaken kiest.
2. Open in het nieuwe project **SQL Editor → New query**, plak de volledige inhoud van `supabase/schema.sql` en voer die uit. Dit maakt de tabellen aan en voegt de standaardcampagne toe. De `accounts`-tabel is leeg; de CRM-matchlijst in de app blijft lokaal.
3. Haal de **Project URL** en de **publishable key** op via **Project Settings → API** (of **Connect**). Gebruik nooit de `service_role`-sleutel in de browser.
4. Zet de aanmelding op uitnodiging-only: in **Authentication → Settings / User Signups**, schakel nieuwe publieke gebruikersregistraties uit. E-mail/wachtwoord-aanmelding blijft aan. De RLS-policies in `schema.sql` staan database-toegang alleen toe voor ingelogde gebruikers.
5. Stel onder **Authentication → URL Configuration** de Site URL in op `https://rpbeuk.github.io/leadscanner/` en voeg die URL toe aan de toegestane redirect URLs. Nodig daarna jezelf en medewerkers uit onder **Authentication → Users → Invite user**. Er is geen registratieknop in de app. Uitgenodigde gebruikers kunnen via **Wachtwoord vergeten?** hun wachtwoord instellen.
6. Voor betrouwbare uitnodigings- en wachtwoordherstel-e-mails configureer je een eigen SMTP-provider onder **Authentication → SMTP Settings**. Supabase' standaard e-mailservice is beperkt.

Dit is een **nieuwe, lege database**: bestaande cloudleads worden niet gekopieerd. De app gebruikt ook een nieuwe lokale browserdatabase, zodat oude lokaal opgeslagen leads niet automatisch naar het nieuwe project worden gesynchroniseerd. De oude browserdatabase wordt niet verwijderd.

## 3. Azure OpenAI (handschriftherkenning)
1. portal.azure.com → resource aanmaken (Azure OpenAI of Foundry). Regio in de EU. Netwerk: **All networks** (anders kan Supabase er niet bij).
2. In de Foundry-portal een **model uitrollen dat afbeeldingen kan lezen** (vision), bij voorkeur het nieuwste volledige model (geen mini/nano: handschrift met vaktermen vraagt de grotere variant). Noteer de **deploymentnaam** (kolom *Name* onder Deployments; dat is niet per se de modelnaam).
3. Bij de resource → *Keys and Endpoint*: kopieer endpoint en Key 1.
   Het endpoint heeft de vorm `https://<resource>.services.ai.azure.com` (Foundry) of `https://<resource>.openai.azure.com`. De Edge Function gebruikt de route `…/openai/v1/chat/completions`.

## 4. Supabase Edge Function
De functie moet opnieuw op het **nieuwe** Supabase-project worden uitgerold:
1. Installeer de Supabase CLI, voer `supabase login` uit en link de repo aan het nieuwe project met `supabase link --project-ref <project-ref>`.
2. Deploy met de naam `scan-form`: `supabase functions deploy scan-form --no-verify-jwt`.
3. Voeg in **Edge Functions → Secrets** toe:

| Naam | Waarde |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | endpoint zonder slash aan het eind |
| `AZURE_OPENAI_KEY` | Key 1 uit Azure |
| `AZURE_OPENAI_DEPLOYMENT` | deploymentnaam uit Foundry |
| `SCAN_ACCESS_CODE` | zelfbedachte code (bijv. drie woorden + cijfers) |

4. Controleer dat de function `scan-form` actief is en **Verify JWT** uit staat. De app verstuurt een publishable key en een aparte `SCAN_ACCESS_CODE`.

Na elke wijziging aan `index.ts` (bijv. de prompt) moet je de function **opnieuw deployen**; de GitHub-deploy doet dat niet.

## 5. Koppel de app aan je nieuwe project
1. Werk lokaal het genegeerde `.env`-bestand bij met de nieuwe `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY`-waarden uit stap 2. `.env.example` toont de namen. Start de dev-server opnieuw.
2. Open de repo → **Settings → Secrets and variables → Actions** en vervang de secrets `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` door de nieuwe projectwaarden. Voer deze waarden niet in broncode, issues of chat in.
3. De app gebruikt standaard de Edge Function `scan-form`. Als je een andere naam kiest, stel die dan in bij GitHub **Settings → Secrets and variables → Actions → Variables** als `VITE_OCR_FUNCTION_NAME` en gebruik lokaal dezelfde variabele in `.env`.
4. Publiceer de app-code met een pull request naar `main` nadat het nieuwe project, de uitgenodigde eigenaar en de nieuwe GitHub Secrets klaarstaan. De workflow `.github/workflows/deploy.yml` bouwt met de nieuwe secrets en publiceert de app op GitHub Pages.
5. Na de deploy: sluit de oude site op mobiel helemaal af, open `https://rpbeuk.github.io/leadscanner/` opnieuw en log in met je uitgenodigde account.

> Zodra je de GitHub secrets vervangt en de gewijzigde app live staat, wijst de openbare app naar jouw project. De publishable key is zichtbaar voor bezoekers; de bescherming komt van uitgeschakelde publieke registratie en de RLS-policies, niet van geheimhouding van die key.

## 6. In de app (per telefoon)
*Instellingen* → **Toegangscode Azure OCR** invullen (precies gelijk aan `SCAN_ACCESS_CODE`, inclusief kleine letters en streepjes). Dit wordt alleen in de browser van die telefoon bewaard.

## Gedeelde OCR-woordenschat
Voer voor een bestaande database `supabase/migrations/20261112230000_shared_ocr_corrections.sql` uit voordat de bijgewerkte app wordt gepubliceerd.
Correcties in instelling, afdeling en onderzoeksnotities worden gedeeld met alle ingelogde medewerkers, ook tussen campagnes en tussen deze drie velden. Bestaande correcties tellen direct mee. Contactnamen en e-mailadressen blijven persoonlijk.
Iedere medewerker telt per woordpaar eenmaal mee. Bij evenveel stemmen voor verschillende correcties wordt geen gedeelde correctie toegepast; een persoonlijke correctie heeft altijd voorrang. De toepassing gebeurt na de beeldherkenning, zonder het Azure-model opnieuw te trainen.
De view deelt alleen woordparen, geen gebruikers-ID's of volledige leads. Hoofdletters en accenten blijven behouden. Verwijderen of aanpassen van de persoonlijke broncorrectie werkt direct door in de gedeelde woordenschat.

## Lead Scanner
Leads staan van boven naar beneden in opnamevolgorde, met de oudste lead bovenaan. **Queued lead #** en **Analyzing lead #** staan onder de bestaande leads. Na analyse komt elke lead op zijn plaats in de opnamevolgorde, ook als analyses in een andere volgorde klaar zijn. De opnametijd wordt bewaard bij synchronisatie.
In de Excel-export krijgen bevestigde leads een lichtgroene rij; andere leads hebben geen achtergrondkleur. Aan de notities wordt de laatst geregistreerde medewerker toegevoegd (degene die de lead verzamelde of wijzigde).

## Note Scanner
Klik op het logo of de scannernaam om te wisselen tussen Lead Scanner en Note Scanner.
Voeg in Note Scanner foto's van een of meer handgeschreven pagina's toe. Zet ze met de pijlen in leesvolgorde en kies **Process photos & Email**.
Alle pagina's worden samengevoegd tot een tekst met dezelfde persoonlijke/gedeelde woordcorrecties. De app opent een e-mailconcept met de volledige tekst, gericht aan het e-mailadres van de ingelogde medewerker. De medewerker verstuurt dit zelf in de e-mailapp. Er wordt geen lead aangemaakt of naar Supabase gesynchroniseerd.
De foto's en bewerkbare transcriptie blijven behouden bij wisselen tussen scanners of bij een scanfout, maar niet na het herladen van de pagina. **Send via email** heropent het concept zonder opnieuw te scannen. Als de e-mailapp niet opent of lange teksten afkapt, selecteer en kopieer de volledige tekst uit het tekstvak om die zelf in een e-mail te plakken.
Voor deze functie moeten zowel de app als `supabase/functions/scan-form/index.ts` worden gedeployd. De nieuwe `mode: "notes"` gebruikt een aparte transcriptieprompt; bestaande formulieraanvragen blijven ondersteund.
De microfoon tussen **Image** en de prullenbakken start live dicteren; druk opnieuw om te stoppen. Kies de gewenste dictatietaal. Gesproken tekst wordt toegevoegd aan de bewerkbare notities en kan ook zonder foto's worden gemaild. De gedeelde en persoonlijke woordcorrecties worden bij het openen van het e-mailconcept toegepast.
Live dicteren vereist browserondersteuning en microfoontoestemming. De browser kan audio naar zijn spraakdienst sturen; Note Scanner slaat geen audio-opname op. Bij wisselen naar Lead Scanner stopt het dicteren.

## Poster Scanner
Selecteer **Poster Scanner** via het scannermenu en maak of kies een duidelijke foto van een wetenschappelijke poster. De foto wordt via de bestaande scanfunctie naar Azure gestuurd voor herkenning van de titel, de laatste auteur en diens expliciet gekoppelde instelling(en). De uitkomst wordt automatisch als kaart opgeslagen; ontbrekende waarden worden aangeduid als niet herkend en kunnen na export in Excel worden aangevuld. Controleer de herkenning, want posterfoto's en affiliaties kunnen onduidelijk zijn.

De kaarten blijven in de browser van dit apparaat bewaard, afzonderlijk per aangemelde gebruiker; ze worden niet met andere apparaten gedeeld en kunnen verdwijnen als browsergegevens worden gewist. De foto zelf wordt niet blijvend opgeslagen. **Download Excel** exporteert alle kaarten als rijen. De kaarten worden niet naar ScienceMap gestuurd. Voor deze functie moeten zowel de app als de `scan-form` Edge Function met posterondersteuning worden gedeployd.

## Problemen oplossen
| Melding | Oorzaak / oplossing |
|---|---|
| `Azure: function niet bereikt…` / *Failed to fetch* | Function niet uitgerold, verkeerde functienaam, of **Verify JWT** staat aan |
| `Ongeldige toegangscode` | Code in app ≠ secret `SCAN_ACCESS_CODE` |
| `Function is not configured (missing secrets)` | Een van de vier secrets ontbreekt |
| `Azure 401/403` | Verkeerde of ingetrokken sleutel |
| `Azure 404` | Verkeerde deploymentnaam of endpoint |
| `Azure 429/5xx` | Quotum of tijdelijke overbelasting; opnieuw proberen |
| Oude gedrag na deploy | Pagina helemaal sluiten en opnieuw openen (cache) |
