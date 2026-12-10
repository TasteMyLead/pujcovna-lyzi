// Půjčovna lyží – prototyp podle analytického zadání Ú5 (TO-BE model z Ú4)
// Data se ukládají do localStorage prohlížeče. SMS a e-maily se jen zapisují do záložky Zprávy.
"use strict";

const KEY = "pujcovna-lyzi-v2";
const DAY = 24 * 60 * 60 * 1000;
const USERS = [
  { id: 1, jmeno: "Jana (obsluha)", role: "Obsluha", pin: "1111" },
  { id: 2, jmeno: "Petr (technik)", role: "Technik", pin: "2222" },
  { id: 3, jmeno: "Marek (vedoucí)", role: "Vedoucí", pin: "3333" },
];
const TYPY_POSKOZENI = [
  "žádné",
  "povrchové škrábance",
  "hloubkový škrábanec skluznice",
  "poškozená hrana",
  "poškozené vázání",
  "zlomená lyže / delaminace",
];
const DO_SERVISU = [
  "Střední poškození",
  "Vážné poškození",
  "Nezařazené poškození",
];

// ---------- data ----------
function seed() {
  const typy = [
    { id: 1, nazev: "Sjezdové lyže", cenaDen: 250, jistina: 1500 },
    { id: 2, nazev: "Snowboard", cenaDen: 300, jistina: 1800 },
    { id: 3, nazev: "Běžky", cenaDen: 150, jistina: 1000 },
  ];
  const kusy = [];
  const add = (typ, vel, misto, cena) =>
    kusy.push({
      id: kusy.length + 1,
      kod: "K" + String(kusy.length + 1).padStart(3, "0"),
      typ,
      velikost: vel,
      misto,
      stav: "Volný",
      cena,
    });
  [150, 155, 160, 160, 160, 170, 175].forEach((v, i) =>
    add(1, v, "Stojan A / " + (i + 1), 9000),
  );
  [145, 150, 155].forEach((v, i) => add(2, v, "Stojan B / " + (i + 1), 8000));
  [180, 190].forEach((v, i) => add(3, v, "Stojan C / " + (i + 1), 4000));
  return {
    typy,
    kusy,
    zakaznici: [],
    vypujcky: [],
    zpravy: [],
    audit: [],
    offsetMin: 0,
    nextVyp: 1,
    nextZak: 1,
  };
}
let S = load();
let U = null; // přihlášený uživatel
let view = null; // aktivní záložka
let ui = {}; // dočasný stav formulářů

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.kusy) return s;
  } catch (e) {}
  return seed();
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (e) {
    toast("Nepodařilo se uložit data (plné úložiště prohlížeče).");
  }
}
const now = () => Date.now() + S.offsetMin * 60000;
const typ = (id) => S.typy.find((t) => t.id === id);
const kus = (id) => S.kusy.find((k) => k.id === id);
const vyp = (id) => S.vypujcky.find((v) => v.id === id);
const zak = (id) => S.zakaznici.find((z) => z.id === id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (t) =>
  new Date(t).toLocaleString("cs-CZ", {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const kc = (n) => Math.round(n).toLocaleString("cs-CZ") + " Kč";
const toLocalInput = (t) => {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
function audit(co) {
  S.audit.push({ cas: now(), kdo: U ? U.jmeno : "Systém", co });
}
function setKus(k, stav) {
  audit(`Kus ${k.kod}: ${k.stav} → ${stav}`);
  k.stav = stav;
}
function setVyp(v, stav) {
  audit(`Výpůjčka č. ${v.id}: ${v.stav} → ${stav}`);
  v.stav = stav;
}
function zprava(kanal, komu, text) {
  S.zpravy.push({ cas: now(), kanal, komu, text });
}
function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t;
  el.style.display = "block";
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.style.display = "none"), 3500);
}

// ---------- business logika (automatické úlohy TO-BE) ----------
// FR-01 Vyhledat volné kusy
function jeVolny(k, od, doo, ignoreId) {
  if (k.stav === "V servisu") return false;
  return !S.vypujcky.some(
    (v) =>
      v.kusId === k.id &&
      v.id !== ignoreId &&
      ["Rozpracovaná", "Vydaná"].includes(v.stav) &&
      v.od < doo &&
      od < v.do,
  );
}
function volneKusy(typId, velikost, od, doo) {
  return S.kusy
    .filter(
      (k) => k.typ === typId && k.velikost === velikost && jeVolny(k, od, doo),
    )
    .sort((a, b) => a.misto.localeCompare(b.misto));
}
// FR-02 náhrada: nejbližší menší a větší volná velikost a nejbližší volný termín
function nahrady(typId, velikost, od, doo) {
  const vel = [
    ...new Set(
      S.kusy
        .filter((k) => k.typ === typId && jeVolny(k, od, doo))
        .map((k) => k.velikost),
    ),
  ];
  const mensi = Math.max(...vel.filter((v) => v < velikost)),
    vetsi = Math.min(...vel.filter((v) => v > velikost));
  let termin = null;
  for (let d = 1; d <= 14 && !termin; d++)
    if (volneKusy(typId, velikost, od + d * DAY, doo + d * DAY).length)
      termin = d;
  return {
    mensi: isFinite(mensi) ? mensi : null,
    vetsi: isFinite(vetsi) ? vetsi : null,
    termin,
  };
}
const pocetDni = (v) => Math.max(1, Math.ceil((v.do - v.od) / DAY));
const zalohaVyse = (v) =>
  pocetDni(v) * typ(kus(v.kusId).typ).cenaDen + typ(kus(v.kusId).typ).jistina; // FR-05

// FR-10 Vyhodnotit poškození podle sazebníku – stejná pravidla jako sazebnik_poskozeni.dmn (hit policy FIRST)
function sazebnik(zaznamenanoPriVydeji, typPoskozeni, rozsahCm) {
  const r = (kategorie, poplatek, vedouci) => ({
    kategorie,
    poplatek,
    vedouci,
  });
  if (zaznamenanoPriVydeji) return r("Původní poškození", 0, false);
  if (typPoskozeni === "žádné") return r("Bez poškození", 0, false);
  if (typPoskozeni === "povrchové škrábance")
    return r("Běžné opotřebení", 0, false);
  if (typPoskozeni === "hloubkový škrábanec skluznice" && rozsahCm <= 10)
    return r("Drobné poškození", 300, false);
  if (typPoskozeni === "hloubkový škrábanec skluznice" && rozsahCm > 10)
    return r("Střední poškození", 600, false);
  if (typPoskozeni === "poškozená hrana" && rozsahCm <= 5)
    return r("Drobné poškození", 400, false);
  if (typPoskozeni === "poškozená hrana" && rozsahCm > 5)
    return r("Střední poškození", 900, false);
  if (["poškozené vázání", "zlomená lyže / delaminace"].includes(typPoskozeni))
    return r("Vážné poškození", null, true);
  return r("Nezařazené poškození", null, true);
}
// FR-12 Sestavit vyúčtování
function vyuctovani(v) {
  const t = typ(kus(v.kusId).typ);
  const pujcovne = pocetDni(v) * t.cenaDen;
  const zpozdeniMin = Math.max(0, (v.vraceno - v.do) / 60000);
  const zpozdeni =
    zpozdeniMin <= 30 ? 0 : Math.ceil(zpozdeniMin / 1440) * t.cenaDen;
  const poskozeni = v.posouzeni
    ? v.posouzeni.poplatek
    : v.kontrola.poplatek || 0;
  const zaloha = v.zaloha.castka;
  return {
    pujcovne,
    zpozdeniMin: Math.round(zpozdeniMin),
    zpozdeni,
    poskozeni,
    zaloha,
    vysledek: pujcovne + zpozdeni + poskozeni - zaloha,
  };
}
// FR-08 Odeslat upomínku – časovač 1 h po termínu, jen jednou
function kontrolaUpominek() {
  let zmena = false;
  S.vypujcky
    .filter(
      (v) => v.stav === "Vydaná" && !v.upominka && now() > v.do + 60 * 60000,
    )
    .forEach((v) => {
      const z = zak(v.zakaznikId),
        t = typ(kus(v.kusId).typ);
      const text = `Půjčovna lyží: výpůjčka č. ${v.id} měla být vrácena ${fmt(v.do)}. Vraťte prosím vybavení co nejdříve, za každý započatý den zpoždění účtujeme ${t.cenaDen} Kč.`;
      if (z.telefon) zprava("SMS", z.telefon, text);
      else zprava("e-mail", z.email || "(bez kontaktu)", text);
      v.upominka = now();
      audit(`Upomínka k výpůjčce č. ${v.id}`);
      zmena = true;
    });
  if (zmena) save();
}

// ---------- akce ----------
const A = {
  login() {
    const u = USERS.find((x) => x.id === +val("lg-user"));
    if (!u || val("lg-pin") !== u.pin) return toast("Špatný PIN.");
    U = u;
    view = tabsFor(U)[0][0];
    render();
  },
  logout() {
    U = null;
    render();
  },
  tab(t) {
    view = t;
    ui = {};
    render();
  },
  time(min) {
    S.offsetMin = min === 0 ? 0 : S.offsetMin + min;
    save();
    render();
  },
  // UC: Zarezervovat kus
  hledat() {
    const f = {
      typ: +val("f-typ"),
      vel: +val("f-vel"),
      od: new Date(val("f-od")).getTime(),
      do: new Date(val("f-do")).getTime(),
    };
    if (!f.vel || !f.od || !f.do || f.do <= f.od)
      return toast("Zadejte velikost a platný termín (do musí být po od).");
    if (f.od < now() - 15 * 60000)
      return toast("Termín od nemůže být v minulosti.");
    ui.f = f;
    ui.vysledek = volneKusy(f.typ, f.vel, f.od, f.do);
    ui.nahrada = ui.vysledek.length ? null : nahrady(f.typ, f.vel, f.od, f.do);
    render();
  },
  pouzijNahradu(vel, posun) {
    const f = ui.f;
    if (vel) f.vel = vel;
    if (posun) {
      f.od += posun * DAY;
      f.do += posun * DAY;
    }
    ui.vysledek = volneKusy(f.typ, f.vel, f.od, f.do);
    ui.nahrada = ui.vysledek.length ? null : nahrady(f.typ, f.vel, f.od, f.do);
    render();
  },
  rezervovat(kusId) {
    const f = ui.f,
      k = kus(kusId);
    if (f.od < now() - 15 * 60000)
      return toast("Termín od nemůže být v minulosti.");
    if (!jeVolny(k, f.od, f.do)) {
      toast("Kus už je rezervovaný.");
      return A.hledat();
    } // znovu ověřit (FR-03)
    const v = {
      id: S.nextVyp++,
      kusId,
      zakaznikId: null,
      od: f.od,
      do: f.do,
      stav: "Rozpracovaná",
      vytvoreno: now(),
      podpis: null,
      zaloha: null,
      vydej: null,
      predano: null,
      vraceno: null,
      kontrola: null,
      posouzeni: null,
      upominka: null,
      sporna: false,
    };
    S.vypujcky.push(v);
    audit(`Založena výpůjčka č. ${v.id}`);
    setKus(k, "Rezervovaný");
    save();
    toast(`Výpůjčka č. ${v.id} založena, kus ${k.kod} je rezervovaný.`);
    ui = {};
    view = "smlouvy";
    render();
  },
  zrusit(id) {
    const v = vyp(id);
    if (!confirm2(`Zrušit výpůjčku č. ${id}?`)) return;
    setVyp(v, "Zrušená");
    setKus(kus(v.kusId), "Volný");
    save();
    render();
  },
  // UC: Sepsat smlouvu a přijmout zálohu
  najitZakaznika(id) {
    const doklad = val("z-doklad-" + id).trim();
    if (!doklad) return toast("Zadejte číslo dokladu.");
    const z = S.zakaznici.find((x) => x.doklad === doklad);
    ui["z" + id] = z ? { ...z, nalezen: true } : { doklad, nalezen: false };
    render();
  },
  ulozitZakaznika(id) {
    const v = vyp(id),
      d = ui["z" + id];
    const data = {
      doklad: d.doklad,
      jmeno: val("z-jmeno-" + id).trim(),
      prijmeni: val("z-prijmeni-" + id).trim(),
      telefon: val("z-tel-" + id).trim(),
      email: val("z-email-" + id).trim(),
    };
    if (!data.jmeno || !data.prijmeni)
      return toast("Vyplňte jméno a příjmení.");
    let z = S.zakaznici.find((x) => x.doklad === data.doklad);
    if (z) Object.assign(z, data);
    else {
      z = { id: S.nextZak++, ...data };
      S.zakaznici.push(z);
    }
    v.zakaznikId = z.id;
    audit(`Zákazník ${z.jmeno} ${z.prijmeni} k výpůjčce č. ${id}`);
    save();
    render();
  },
  ulozitPodpis(id) {
    const c = document.getElementById("sign-" + id);
    if (!c.dataset.drawn) return toast("Zákazník se musí podepsat.");
    vyp(id).podpis = c.toDataURL("image/png");
    audit(`Smlouva k výpůjčce č. ${id} podepsána`);
    save();
    render();
  },
  prijmoutZalohu(id) {
    const v = vyp(id);
    v.zaloha = {
      castka: zalohaVyse(v),
      zpusob: val("zal-zp-" + id),
      cas: now(),
    };
    audit(`Záloha ${kc(v.zaloha.castka)} k výpůjčce č. ${id}`);
    save();
    render();
  },
  // UC: Vydat lyže
  async nacistVydej(id) {
    const v = vyp(id),
      k = kus(v.kusId),
      kod = val("vy-kod-" + id)
        .trim()
        .toUpperCase();
    if (kod !== k.kod)
      return toast(
        `Kód ${kod || "(prázdný)"} nepatří k rezervovanému kusu ${k.kod}. Nic se neuložilo.`,
      );
    const file = document.getElementById("vy-foto-" + id).files[0];
    if (!file) return toast("Vyfoťte stav lyží (aspoň jedna fotka).");
    v.vydej = { kod, foto: await zmensitFoto(file), cas: now() };
    setKus(k, "Vydaný");
    save();
    render();
  },
  predat(id) {
    const v = vyp(id);
    if (chybi(v).length) return toast("Chybí: " + chybi(v).join(", "));
    v.predano = now();
    setVyp(v, "Vydaná");
    save();
    toast(`Lyže předány, výpůjčka č. ${id} je Vydaná.`);
    render();
  },
  // UC: Přijmout vrácené lyže
  najitVraceni() {
    const kod = val("vr-kod").trim().toUpperCase(),
      k = S.kusy.find((x) => x.kod === kod);
    const v =
      k && S.vypujcky.find((x) => x.kusId === k.id && x.stav === "Vydaná");
    if (!v) {
      ui.vr = null;
      return toast(
        `Kus ${kod || "(prázdný)"} nemá otevřenou výpůjčku. Nic se neuložilo.`,
      );
    }
    ui.vr = v.id;
    render();
  },
  async vyhodnotit(id) {
    const v = vyp(id),
      typP = val("vr-typ"),
      cm = parseFloat(val("vr-cm")),
      zazn = document.getElementById("vr-zazn").checked;
    if (
      ["hloubkový škrábanec skluznice", "poškozená hrana"].includes(typP) &&
      !(cm > 0)
    )
      return toast("Zadejte rozsah poškození v cm.");
    const file = document.getElementById("vr-foto").files[0];
    const vysl = sazebnik(zazn, typP, cm);
    v.vraceno = now();
    v.kontrola = {
      typ: typP,
      cm: isNaN(cm) ? null : cm,
      zaznamenano: zazn,
      foto: file ? await zmensitFoto(file) : null,
      ...vysl,
      cas: now(),
    };
    audit(`Kontrola výpůjčky č. ${id}: ${vysl.kategorie}`);
    if (vysl.vedouci) {
      setVyp(v, "K posouzení");
      toast(`${vysl.kategorie} – případ jde k vedoucímu.`);
    } else {
      v.vyuctovani = vyuctovani(v);
      setVyp(v, "K vypořádání");
      toast(
        `${vysl.kategorie}, poplatek ${kc(vysl.poplatek)}. Výpůjčka jde k vypořádání.`,
      );
    }
    ui.vr = null;
    save();
    render();
  },
  // UC: Posoudit vážné poškození (vedoucí)
  posoudit(id) {
    const v = vyp(id),
      p = parseFloat(val("po-pop-" + id)),
      z = val("po-zd-" + id).trim(),
      max = kus(v.kusId).cena;
    if (isNaN(p) || p < 0 || p > max)
      return toast(`Poplatek musí být 0 až ${kc(max)} (pořizovací cena kusu).`);
    if (!z) return toast("Bez zdůvodnění nejde posouzení uložit.");
    v.posouzeni = { poplatek: p, zduvodneni: z, kdo: U.jmeno, cas: now() };
    v.sporna = false;
    v.vyuctovani = vyuctovani(v);
    setVyp(v, "K vypořádání");
    save();
    render();
  },
  // UC: Vypořádat zálohu
  vyporadat(id) {
    const v = vyp(id),
      z = zak(v.zakaznikId),
      k = kus(v.kusId),
      r = v.vyuctovani;
    v.vyporadano = now();
    setVyp(v, "Uzavřená");
    setKus(
      k,
      DO_SERVISU.includes(v.kontrola.kategorie) ? "V servisu" : "Volný",
    );
    if (z.email)
      zprava(
        "e-mail",
        z.email,
        `Doklad k výpůjčce č. ${v.id}: půjčovné ${kc(r.pujcovne)}, zpoždění ${kc(r.zpozdeni)}, poškození ${kc(r.poskozeni)}, záloha ${kc(r.zaloha)}, ${r.vysledek < 0 ? "vráceno " + kc(-r.vysledek) : "doplaceno " + kc(r.vysledek)}.`,
      );
    save();
    toast(`Výpůjčka č. ${id} uzavřena, kus ${k.kod}: ${k.stav}.`);
    render();
  },
  sporna(id) {
    const v = vyp(id);
    v.sporna = true;
    setVyp(v, "K posouzení");
    save();
    render();
  },
  zeServisu(id) {
    setKus(kus(id), "Volný");
    save();
    render();
  },
  reset() {
    if (!confirm2("Smazat všechna data a začít znovu?")) return;
    localStorage.removeItem(KEY);
    S = seed();
    save();
    render();
  },
};
function confirm2(t) {
  try {
    return window.confirm(t);
  } catch (e) {
    return true;
  }
}
function val(id) {
  const el = document.getElementById(id);
  return el ? el.value : "";
}
function chybi(v) {
  const c = [];
  if (!v.zakaznikId) c.push("zákazník");
  if (!v.podpis) c.push("podpis smlouvy");
  if (!v.zaloha) c.push("záloha");
  if (!v.vydej) c.push("načtení kódu a fotka");
  return c;
}
function zmensitFoto(file) {
  // NFR-05: fotky max. ~500 kB
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 800 / Math.max(img.width, img.height)),
          c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => res(null);
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

// ---------- zobrazení ----------
function tabsFor(u) {
  const t = {
    Obsluha: [
      ["nova", "Nová výpůjčka"],
      ["smlouvy", "Smlouvy a zálohy"],
      ["vyporadani", "K vypořádání"],
    ],
    Technik: [
      ["vydej", "Výdej"],
      ["vraceni", "Vrácení"],
    ],
    Vedoucí: [
      ["posouzeni", "K posouzení"],
      ["prehled", "Přehled"],
    ],
  }[u.role];
  return [...t, ["zpravy", "Zprávy (SMS/e-mail)"]];
}
function render() {
  kontrolaUpominek();
  document.getElementById("clock").textContent =
    new Date(now()).toLocaleString("cs-CZ") +
    (S.offsetMin ? ` (+${Math.round(S.offsetMin / 60)} h)` : "");
  const app = document.getElementById("app"),
    tabs = document.getElementById("tabs"),
    user = document.getElementById("user");
  if (!U) {
    tabs.innerHTML = "";
    user.innerHTML = "";
    app.innerHTML = `<div class="card login"><h3>Přihlášení</h3>
      <label>Uživatel <select id="lg-user">${USERS.map((u) => `<option value="${u.id}">${u.jmeno}</option>`).join("")}</select></label>
      <label>PIN <input id="lg-pin" type="password" inputmode="numeric" placeholder="1111 / 2222 / 3333"></label>
      <div class="row"><button id="lg-btn" data-act="login">Přihlásit</button></div>
      <p class="muted">Testovací PINy: obsluha 1111, technik 2222, vedoucí 3333.</p></div>`;
    return;
  }
  user.innerHTML = `${esc(U.jmeno)} <button class="small ghost" data-act="logout">Odhlásit</button>`;
  tabs.innerHTML = tabsFor(U)
    .map(
      ([id, n]) =>
        `<button class="${id === view ? "active" : ""}" data-act="tab" data-arg="${id}">${n}</button>`,
    )
    .join("");
  app.innerHTML = (V[view] || (() => ""))();
  document.querySelectorAll("canvas.sign").forEach(initSign);
}
const vypInfo = (v) => {
  const k = kus(v.kusId);
  return `č. ${v.id} · ${esc(typ(k.typ).nazev)} ${k.velikost} cm · kus <b>${k.kod}</b> (${esc(k.misto)}) · ${fmt(v.od)} – ${fmt(v.do)}`;
};
const prazdne = (t) => `<div class="card muted">${t}</div>`;

const V = {
  nova() {
    const f = ui.f || { typ: 1, vel: 160, od: now(), do: now() + 2 * DAY };
    let out = `<div class="card"><h3>Zadat požadavek</h3><div class="row">
      <label>Typ <select id="f-typ">${S.typy.map((t) => `<option value="${t.id}" ${t.id === f.typ ? "selected" : ""}>${t.nazev}</option>`).join("")}</select></label>
      <label>Velikost (cm) <input id="f-vel" type="number" value="${f.vel}" style="width:110px"></label>
      <label>Od <input id="f-od" type="datetime-local" min="${toLocalInput(now())}" value="${toLocalInput(f.od)}"></label>
      <label>Do <input id="f-do" type="datetime-local" min="${toLocalInput(now())}" value="${toLocalInput(f.do)}"></label>
      <button id="btn-hledat" data-act="hledat">Hledat volné kusy</button></div></div>`;
    if (ui.vysledek) {
      if (ui.vysledek.length) {
        out += `<div class="card"><h3>Volné kusy (${ui.vysledek.length})</h3><table><tr><th>Kód</th><th>Velikost</th><th>Místo</th><th></th></tr>
          ${ui.vysledek.map((k) => `<tr><td><b>${k.kod}</b></td><td>${k.velikost} cm</td><td>${esc(k.misto)}</td><td><button class="small" data-act="rezervovat" data-arg="${k.id}">Rezervovat</button></td></tr>`).join("")}</table></div>`;
      } else {
        const n = ui.nahrada;
        out += `<div class="card"><h3 class="warn">Žádný volný kus – nabídněte zákazníkovi náhradu</h3><div class="row">
          ${n.mensi ? `<button class="secondary" data-act="pouzijNahradu" data-arg="${n.mensi}">Menší velikost ${n.mensi} cm</button>` : ""}
          ${n.vetsi ? `<button class="secondary" data-act="pouzijNahradu" data-arg="${n.vetsi}">Větší velikost ${n.vetsi} cm</button>` : ""}
          ${n.termin ? `<button class="secondary" data-act="pouzijNahradu" data-arg="0" data-arg2="${n.termin}">Stejná velikost o ${n.termin} ${n.termin === 1 ? "den" : "dny/dní"} později</button>` : ""}
          ${!n.mensi && !n.vetsi && !n.termin ? "<span>Ani náhrada není k dispozici.</span>" : ""}</div>
          <p class="muted">Výpůjčka se nezakládá, dokud zákazník nepřijme náhradu.</p></div>`;
      }
    }
    return out;
  },
  smlouvy() {
    const list = S.vypujcky.filter((v) => v.stav === "Rozpracovaná");
    if (!list.length)
      return prazdne(
        "Žádné rozpracované výpůjčky. Novou založíte v záložce Nová výpůjčka.",
      );
    return list
      .map((v) => {
        const z = zak(v.zakaznikId),
          d = ui["z" + v.id],
          t = typ(kus(v.kusId).typ);
        const krok1 = z
          ? `<p class="ok">✓ ${esc(z.jmeno)} ${esc(z.prijmeni)}, doklad ${esc(z.doklad)}</p>`
          : `<div class="row"><label>Číslo dokladu <input id="z-doklad-${v.id}" value="${esc(d?.doklad)}"></label><button class="secondary" data-act="najitZakaznika" data-arg="${v.id}">Najít</button></div>
         ${
           d
             ? `<p class="muted">${d.nalezen ? "Stálý zákazník – údaje předvyplněny." : "Nový zákazník – vyplňte údaje."}</p>
         <div class="row"><label>Jméno <input id="z-jmeno-${v.id}" value="${esc(d.jmeno)}"></label><label>Příjmení <input id="z-prijmeni-${v.id}" value="${esc(d.prijmeni)}"></label></div>
         <div class="row"><label>Telefon <input id="z-tel-${v.id}" value="${esc(d.telefon)}"></label><label>E-mail <input id="z-email-${v.id}" value="${esc(d.email)}"></label>
         <button data-act="ulozitZakaznika" data-arg="${v.id}">Uložit zákazníka</button></div>`
             : ""
         }`;
        const smlouva = `SMLOUVA O VÝPŮJČCE č. ${v.id}\nZákazník: ${z ? esc(z.jmeno + " " + z.prijmeni) + ", doklad " + esc(z.doklad) : "—"}\nVybavení: ${esc(t.nazev)} ${kus(v.kusId).velikost} cm, kus ${kus(v.kusId).kod}\nTermín: ${fmt(v.od)} – ${fmt(v.do)} (${pocetDni(v)} dní)\nPůjčovné: ${kc(pocetDni(v) * t.cenaDen)}, záloha: ${kc(zalohaVyse(v))}\nZpoždění nad 30 min: ${kc(t.cenaDen)} za každý začatý den. Poškození se účtuje podle sazebníku poškození.`;
        const krok2 = v.podpis
          ? `<p class="ok">✓ Smlouva podepsána</p><img class="photo" src="${v.podpis}" alt="podpis">`
          : z
            ? `<div class="contract">${smlouva}</div><p class="muted">Podpis zákazníka:</p><canvas class="sign" id="sign-${v.id}" width="420" height="140"></canvas>
            <div class="row"><button data-act="ulozitPodpis" data-arg="${v.id}">Uložit podpis</button><button class="secondary" data-act="smazatPodpis" data-arg="${v.id}">Smazat</button></div>`
            : `<p class="muted">Nejdřív zákazník.</p>`;
        const krok3 = v.zaloha
          ? `<p class="ok">✓ Záloha ${kc(v.zaloha.castka)} přijata (${esc(v.zaloha.zpusob)})</p>`
          : v.podpis
            ? `<p>Záloha: <b>${kc(zalohaVyse(v))}</b> (${pocetDni(v)} × ${kc(t.cenaDen)} + jistina ${kc(t.jistina)})</p>
           <div class="row"><label>Způsob <select id="zal-zp-${v.id}"><option>hotově</option><option>karta</option></select></label><button data-act="prijmoutZalohu" data-arg="${v.id}">Potvrdit přijetí zálohy</button></div>`
            : `<p class="muted">Nejdřív podpis smlouvy.</p>`;
        return `<div class="card"><h3>Výpůjčka ${vypInfo(v)}</h3><div class="steps">
        <div class="step ${z ? "done" : ""}"><b>1. Zákazník</b>${krok1}</div>
        <div class="step ${v.podpis ? "done" : ""}"><b>2. Smlouva</b>${krok2}</div>
        <div class="step ${v.zaloha ? "done" : ""}"><b>3. Záloha</b>${krok3}</div></div>
        <div class="row"><span class="muted">Výdej lyží: ${v.vydej ? "kód načten" : "technik zatím nenačetl kód"}</span>
        <button class="small danger" data-act="zrusit" data-arg="${v.id}">Zrušit výpůjčku</button></div></div>`;
      })
      .join("");
  },
  vydej() {
    const list = S.vypujcky.filter((v) => v.stav === "Rozpracovaná");
    if (!list.length) return prazdne("Nic k přípravě.");
    return list
      .map((v) => {
        const k = kus(v.kusId),
          ch = chybi(v);
        return `<div class="card"><h3>Připravit: ${vypInfo(v)}</h3>
        ${
          v.vydej
            ? `<p class="ok">✓ Kód ${v.vydej.kod} načten, stav vyfocen</p><img class="photo" src="${v.vydej.foto}" alt="foto">`
            : `<p>Vezměte kus <b>${k.kod}</b> z místa <b>${esc(k.misto)}</b> a seřiďte vázání.</p>
           <div class="row"><label>Kód kusu <input id="vy-kod-${v.id}" placeholder="např. ${k.kod}"></label>
           <label>Fotka stavu <input id="vy-foto-${v.id}" type="file" accept="image/*" capture="environment"></label>
           <button data-act="nacistVydej" data-arg="${v.id}">Uložit načtení</button></div>`
        }
        <div class="row"><button id="predat-${v.id}" data-act="predat" data-arg="${v.id}" ${ch.length ? "disabled" : ""}>Předat lyže zákazníkovi</button>
        ${ch.length ? `<span class="warn">Chybí: ${ch.join(", ")}</span>` : `<span class="ok">Vše připraveno</span>`}</div></div>`;
      })
      .join("");
  },
  vraceni() {
    let out = `<div class="card"><h3>Přijmout vrácené lyže</h3><div class="row"><label>Kód kusu <input id="vr-kod"></label><button data-act="najitVraceni">Načíst</button></div></div>`;
    const v = ui.vr && vyp(ui.vr);
    if (v) {
      const z = zak(v.zakaznikId);
      out += `<div class="card"><h3>Kontrola stavu – ${vypInfo(v)}</h3><p>Zákazník: ${esc(z.jmeno)} ${esc(z.prijmeni)} · vráceno ${fmt(now())}
        ${now() > v.do + 30 * 60000 ? `<span class="warn">(po termínu)</span>` : ""}</p>
        <p class="muted">Fotka z výdeje:</p><img class="photo" src="${v.vydej.foto}" alt="foto z výdeje">
        <div class="row"><label>Typ nového poškození <select id="vr-typ">${TYPY_POSKOZENI.map((t) => `<option>${t}</option>`).join("")}</select></label>
        <label>Rozsah (cm) <input id="vr-cm" type="number" min="0" style="width:110px"></label>
        <label>Fotka poškození <input id="vr-foto" type="file" accept="image/*" capture="environment"></label></div>
        <label style="flex-direction:row;align-items:center;gap:8px"><input id="vr-zazn" type="checkbox" style="min-height:auto"> Poškození bylo vidět už na fotce z výdeje</label>
        <div class="row"><button id="btn-vyhodnotit" data-act="vyhodnotit" data-arg="${v.id}">Vyhodnotit podle sazebníku</button></div></div>`;
    }
    return out;
  },
  posouzeni() {
    const list = S.vypujcky.filter((v) => v.stav === "K posouzení");
    if (!list.length) return prazdne("Žádné případy k posouzení.");
    return list
      .map(
        (
          v,
        ) => `<div class="card"><h3>${v.sporna ? "Sporný případ" : "Vážné poškození"} – ${vypInfo(v)}</h3>
      <p>Kontrola: <b>${esc(v.kontrola.typ)}</b>${v.kontrola.cm ? `, ${v.kontrola.cm} cm` : ""} → ${esc(v.kontrola.kategorie)}${v.kontrola.poplatek != null ? `, sazebník ${kc(v.kontrola.poplatek)}` : ""}</p>
      <div class="row"><div><p class="muted">Výdej</p><img class="photo" src="${v.vydej.foto}" alt="výdej"></div>
      ${v.kontrola.foto ? `<div><p class="muted">Vrácení</p><img class="photo" src="${v.kontrola.foto}" alt="vrácení"></div>` : ""}</div>
      <div class="row"><label>Poplatek (Kč, max. ${kc(kus(v.kusId).cena)}) <input id="po-pop-${v.id}" type="number" min="0" value="${v.kontrola.poplatek ?? ""}"></label></div>
      <label>Zdůvodnění <textarea id="po-zd-${v.id}"></textarea></label>
      <div class="row"><button data-act="posoudit" data-arg="${v.id}">Uložit posouzení</button></div></div>`,
      )
      .join("");
  },
  vyporadani() {
    const list = S.vypujcky.filter((v) => v.stav === "K vypořádání");
    if (!list.length) return prazdne("Nic k vypořádání.");
    return list
      .map((v) => {
        const r = v.vyuctovani;
        return `<div class="card"><h3>Vyúčtování – ${vypInfo(v)}</h3><table>
        <tr><td>Půjčovné (${pocetDni(v)} dní)</td><td>${kc(r.pujcovne)}</td></tr>
        <tr><td>Zpoždění (${r.zpozdeniMin} min, do 30 min zdarma)</td><td>${kc(r.zpozdeni)}</td></tr>
        <tr><td>Poškození (${esc(v.kontrola.kategorie)}${v.posouzeni ? ", posoudil vedoucí" : ""})</td><td>${kc(r.poskozeni)}</td></tr>
        <tr><td>Záloha</td><td>− ${kc(r.zaloha)}</td></tr>
        <tr><th>${r.vysledek < 0 ? "Vrátit zákazníkovi" : "Zákazník doplatí"}</th><th id="vysledek-${v.id}">${kc(Math.abs(r.vysledek))}</th></tr></table>
        <div class="row"><button data-act="vyporadat" data-arg="${v.id}">Potvrdit vypořádání</button>
        <button class="secondary" data-act="sporna" data-arg="${v.id}">Zákazník nesouhlasí – předat vedoucímu</button></div></div>`;
      })
      .join("");
  },
  prehled() {
    return `<div class="card"><h3>Kusy</h3><table><tr><th>Kód</th><th>Typ</th><th>Velikost</th><th>Místo</th><th>Stav</th><th></th></tr>
      ${S.kusy
        .map(
          (
            k,
          ) => `<tr><td>${k.kod}</td><td>${esc(typ(k.typ).nazev)}</td><td>${k.velikost}</td><td>${esc(k.misto)}</td><td><span class="badge">${k.stav}</span></td>
      <td>${k.stav === "V servisu" ? `<button class="small" data-act="zeServisu" data-arg="${k.id}">Vrátit ze servisu</button>` : ""}</td></tr>`,
        )
        .join("")}</table></div>
      <div class="card"><h3>Výpůjčky</h3><table><tr><th>č.</th><th>Kus</th><th>Zákazník</th><th>Termín</th><th>Stav</th></tr>
      ${S.vypujcky.map((v) => `<tr><td>${v.id}</td><td>${kus(v.kusId).kod}</td><td>${v.zakaznikId ? esc(zak(v.zakaznikId).prijmeni) : "—"}</td><td>${fmt(v.od)} – ${fmt(v.do)}</td><td><span class="badge">${v.stav}</span></td></tr>`).join("") || "<tr><td colspan=5 class='muted'>zatím žádné</td></tr>"}</table></div>
      <div class="card"><h3>Auditní záznam (posledních 15)</h3><table>${S.audit
        .slice(-15)
        .reverse()
        .map(
          (a) =>
            `<tr><td>${fmt(a.cas)}</td><td>${esc(a.kdo)}</td><td>${esc(a.co)}</td></tr>`,
        )
        .join("")}</table>
      <div class="row"><button class="danger" data-act="reset">Smazat data a začít znovu</button></div></div>`;
  },
  zpravy() {
    if (!S.zpravy.length)
      return prazdne(
        "Zatím žádné zprávy. SMS a e-maily se v prototypu neodesílají, jen se zapisují sem.",
      );
    return `<div class="card"><h3>Odeslané zprávy (simulace)</h3><table><tr><th>Čas</th><th>Kanál</th><th>Komu</th><th>Text</th></tr>
      ${S.zpravy
        .slice()
        .reverse()
        .map(
          (z) =>
            `<tr><td>${fmt(z.cas)}</td><td>${z.kanal}</td><td>${esc(z.komu)}</td><td>${esc(z.text)}</td></tr>`,
        )
        .join("")}</table></div>`;
  },
};
A.smazatPodpis = (id) => {
  const c = document.getElementById("sign-" + id);
  c.getContext("2d").clearRect(0, 0, c.width, c.height);
  delete c.dataset.drawn;
};

function initSign(c) {
  const ctx = c.getContext("2d");
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  let draw = false;
  const pos = (e) => {
    const r = c.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * c.width) / r.width,
      ((e.clientY - r.top) * c.height) / r.height,
    ];
  };
  c.addEventListener("pointerdown", (e) => {
    draw = true;
    ctx.beginPath();
    ctx.moveTo(...pos(e));
  });
  c.addEventListener("pointermove", (e) => {
    if (!draw) return;
    ctx.lineTo(...pos(e));
    ctx.stroke();
    c.dataset.drawn = "1";
  });
  ["pointerup", "pointerleave"].forEach((ev) =>
    c.addEventListener(ev, () => (draw = false)),
  );
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act,
    arg = b.dataset.arg;
  if (act === "time") return A.time(+b.dataset.min);
  if (act === "pouzijNahradu")
    return A.pouzijNahradu(+arg || null, +b.dataset.arg2 || 0);
  if (A[act]) A[act](arg !== undefined && /^\d+$/.test(arg) ? +arg : arg);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "lg-pin") A.login();
});
setInterval(() => {
  if (U) {
    kontrolaUpominek();
    document.getElementById("clock").textContent = new Date(
      now(),
    ).toLocaleString("cs-CZ");
  }
}, 30000);
render();
