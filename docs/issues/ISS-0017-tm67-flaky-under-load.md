# ISS-0017 — TM-67 нестабилен при сильной нагрузке на машину

Серьёзность: LOW. Статус: open. Найдено: TEST-DESIGN-VALIDATOR прогона `PROD-20261010-01` (`handoffs/PROD-20261010-01/step-48-test-design-validator.json`, F2). Пункт планки: Q2 (тесты устойчивы и не зависят от часов и нагрузки).

## Что не так

Под нагрузкой в 8 фоновых циклов `yes` на 10 ядрах один полный `npm run check` дал 1108 из 1109: упал TM-67 в `tools/test/team-recovery.test.js` («round 17: RUN_FINISHED 0 !== 1»). Отдельно тот же файл под той же нагрузкой упал в 1 из 4 прогонов. Без нагрузки `npm run check` проходит стабильно (каждый раз 1109 из 1109). К правкам REQ-011 и `ISS-0010` не относится: проверено на коде без них.

## Как исправить

Разобрать, чего именно ждёт TM-67 (раунд 17: событие завершения запуска) и заменить ожидание по времени на ожидание события или добавить повтор опроса с пределом; тест при нагрузке 8 циклов `yes` проходит 20 раз подряд.

## Обновление 2026-12-16: the first red of TM-67 on GitHub, with another symptom

`check.yml` 49745633044 (`ci/m3build-14`, commit 1e8093c): TM-67 red, «round 9: lock», `true !== false` at `tools/test/team-recovery.test.js:1493`, not «round 17: RUN_FINISHED 0 !== 1» as above. `tools/` was equal to the base of the run `M3BUILD-20261215-01`; the same tools tree passed TM-67 in other runs. Full output: `handoffs/M3BUILD-20261215-01/step-06-test-runner.json` (F1). The severity of this record stays LOW; the raised record of the same test is `ISS-0083` (MEDIUM since 2026-12-16), and both are to be taken together.
