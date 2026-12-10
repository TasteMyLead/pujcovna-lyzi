# Půjčovna lyží – prototyp (Ú6, KIT/OMO1)

Pavel Ondráček, Vojtěch Kubíček, TUC_7

Jednoduchá webová aplikace podle analytického zadání z Ú5. Podporuje TO-BE proces zapůjčení lyží z Ú4: vyhledání a rezervaci kusu, smlouvu s podpisem, zálohu, výdej, upomínku, vrácení s kontrolou poškození podle sazebníku, posouzení vedoucím, vyúčtování a uzavření výpůjčky.

## Spuštění

- Online: GitHub Pages tohoto repozitáře.
- Lokálně: otevřít `index.html` v prohlížeči (nic se neinstaluje).

Data se ukládají do prohlížeče (localStorage). Smazat je jde v roli vedoucí v záložce Přehled.

## Přihlášení

| Uživatel | Role | PIN |
|---|---|---|
| Jana | Obsluha pultu | 1111 |
| Petr | Technik výdeje | 2222 |
| Marek | Vedoucí půjčovny | 3333 |

## Jak projít proces

1. Obsluha: Nová výpůjčka → hledat (např. sjezdové lyže 160 cm) → Rezervovat.
2. Obsluha: Smlouvy a zálohy → číslo dokladu → údaje zákazníka → podpis → záloha.
3. Technik: Výdej → kód kusu (např. K003) + fotka → Předat lyže.
4. Tlačítky +1 den / +1 h v hlavičce posunout čas za termín → v záložce Zprávy se objeví upomínka.
5. Technik: Vrácení → kód → typ poškození → Vyhodnotit podle sazebníku.
6. Vedoucí (jen u vážného poškození): K posouzení → poplatek a zdůvodnění.
7. Obsluha: K vypořádání → Potvrdit vypořádání.

## Struktura

- `index.html`, `style.css`, `app.js` – aplikace
- `docs/` – TO-BE model (BPMN) a sazebník poškození (DMN) z Ú4
- `test/test_app.py` – automatický test (Playwright), 35 kontrol podle akceptačních kritérií z Ú5

## Omezení prototypu

SMS a e-maily se neodesílají, jen se zapisují do záložky Zprávy. Kód kusu se zadává ručně. Data jsou jen v jednom prohlížeči, takže dva tablety nesdílí stav. Sazebník je naprogramovaný podle tabulky `docs/sazebnik_poskozeni.dmn`, ne načítaný DMN enginem.

Aplikace vznikla s pomocí AI (Claude). Podrobnosti jsou v protokolu ověření.
