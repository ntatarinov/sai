# ISS-0159 — The section «Программы-исполнители»: the wording wishes of the second fresh reader and the small UI points of the last reviews

Серьёзность: LOW. Статус: open. Найдено: UAT-RUNNER как второй свежий читатель (шаг 08e, F1-F8), REVIEWER (шаг 04f, Low F1, F2), SECURITY-REVIEWER (шаг 03f, Low 1, 2), прогон `M2WORK-20261129-01`; принято ORCH как один дефект Low (`decisions/0142` Addition 15); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (f)), шаг 10. Пункт планки: Q12 (текст понятен владельцу), Q7 и Q10 (только вид). Требования: REQ-118 (критерий 12; выполнен по записи RELEASE-VALIDATOR, шаг 9).

## Что не так

The second fresh reader (step 08e) gave PASS: an owner understands the section without help. These points are left, none blocks; ORCH decided to show them to the owner with his G21 on the final screens and to make no third wording round in this run (decisions/0142 Addition 15).

Wishes of the reader (step 08e, ru and en):

- **(a) F1.** «Включить его снова нельзя: программе понадобится новый ключ.» does not say how to get a new key; proposed: «Включить его снова нельзя. Чтобы программа снова работала, создайте нового исполнителя ниже — он получит новый ключ.»
- **(b) F2.** «Включён» next to «Ещё не выходил на связь» may read as «already working»; proposed: «Включён, ждёт подключения программы».
- **(c) F3.** The line under the key is a bit roundabout; proposed: «Запустить программу с этим ключом пока нельзя: инструкция появится в следующем обновлении Sai. До тех пор сохраните ключ в надёжном месте, например в менеджере паролей.»
- **(d) F4.** «Настоящий ИИ (платно, за ваш счёт)» does not say for what or roughly how much (a hint only if it is true).
- **(e) F5.** «ответы-заготовки» reads slightly odd and does not say that no real work is done (mind word list Б: «бесплатно» is on it, decisions/0142 Addition 14).
- **(f) F6.** The audit page shows «Учётная запись d7924e07» for the owner's rows, and every action has its own «Пароль подтверждён» row, which makes the log twice as long.
- **(g) F7.** The section sits at the bottom of the page «Заявки», under eleven request counters (far down on the phone), and after «Отключить» the result line stands under the whole list, not next to the row.
- **(h) F8.** Four English lines a native speaker would not write: «The password is right.», «Your password, to confirm», «First setup of Sai», «NEW WORKER’S ACCESS KEY».

Points of the reviews (`app/public/js/admin/admin.js`, `app/public/admin.html`):

- **(i) REVIEWER 04f F1.** After Cancel or a successful switch-off the focused control is hidden and the focus falls to the page body; a keyboard user has to tab again from the top.
- **(j) REVIEWER 04f F2.** A width change across the phone limit during a call redraws enabled row buttons (a second «Отключить» can open another row's form mid-flight; the running DELETE keeps its own id, no wrong worker is switched off); after a DELETE whose list read fails, the row still shows «Включён» until a reload.
- **(k) SECURITY 03f Low 1.** When `draw()` closes the switch-off form because its worker is no longer active, the typed password stays in the hidden field until the next opening (the admin's own password on his own page).
- **(l) SECURITY 03f Low 2.** A browser may restore the paid radio button on a reload (visible, the server only creates a record and charges nothing).

Related, judged at G21 and not changed now: the dark-red small capitals above the key come from `site.css` and may look like errors (step 08c F10, decisions/0142 Addition 15).

## Доказательство

`handoffs/M2WORK-20261129-01/step-08e-uat-runner-reader2.json` (`result.findings` F1-F8, with the screens named in each), `handoffs/M2WORK-20261129-01/step-04f-reviewer.json` (F1, F2), `handoffs/M2WORK-20261129-01/step-03f-security-reviewer.json` (findings 1, 2); decisions/0142 Addition 15; `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (f)).

## Как исправить

1. After the owner's G21 on the final screens: take his word on (a)-(h) and the small capitals; change the texts in `app/public/shared/i18n/texts.js` for ru, kk and en, with a fresh reader again.
2. (i): give the focus to the row's «Отключить» button (Cancel) or to the result line (after the switch-off). (j): keep the buttons disabled across a redraw while busy; after a failed list read show the row as switched off. (k): call `clearSecrets(offSecrets)` in that branch of `draw()`. (l): `autocomplete="off"` on the mode radios so the free mode is checked on load.
3. Tests: TX for the new texts, WRK-1 for focus and the disabled buttons.

## Маршрут

WF-02 short round or WF-03 after the owner's G21 on the screens of «Программы-исполнители»; before the deploy if he asks for it.
