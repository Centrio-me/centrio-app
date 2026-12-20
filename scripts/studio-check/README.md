# Проверка Centrio 4.0 в Electron

Команды выполняются из корня centrio-app. Для запуска нужен Playwright Core. Если он установлен отдельно, задайте переменную PW_CORE с абсолютным путём к каталогу playwright-core. Браузер используется из зависимостей проекта.

```powershell
npm.cmd run build:renderer
node scripts/studio-check/run.cjs
$env:CENTRIO_QA_SINGLE = '1'
node scripts/studio-check/run.cjs
Remove-Item Env:CENTRIO_QA_SINGLE
$env:CENTRIO_PANELS = '1'
node scripts/studio-check/run.cjs
Remove-Item Env:CENTRIO_PANELS
$env:CENTRIO_FRAME = '1'
node scripts/studio-check/run.cjs
Remove-Item Env:CENTRIO_FRAME
node scripts/studio-check/guide.cjs
node scripts/studio-check/quick-settings.cjs
node_modules/.bin/electron.cmd scripts/studio-check/profile.cjs
node_modules/.bin/electron.cmd scripts/studio-check/plans.cjs
node_modules/.bin/electron.cmd scripts/studio-check/splash.cjs
$env:STUDIO_SHOTS = Join-Path $env:TEMP 'centrio4-check'
node_modules/.bin/electron.cmd scripts/split-check/check.cjs
Remove-Item Env:STUDIO_SHOTS
```

Первый сценарий открывает три тестовые страницы в отдельных webview. Проверяются клики внутри них, выбор панелей, смена фокуса, вынос и возврат окна, размер разделителя, перезагрузка, шесть тем и два интерфейса. Второй сценарий начинается в классическом виде с одним мессенджером и выключенным расширением сплита. Третий проверяет уведомления, поиск, отметку о прочтении, правое меню и диспетчер вкладок. После открытия и закрытия панели проверяется, что клик доходит до страницы мессенджера.

Проверка split-check использует отдельное окно с демонстрационными данными. С переменной STUDIO_SHOTS она также проверяет позднюю загрузку фотографии и все варианты фона в двух оформлениях. Скриншоты хранятся в указанной временной папке.

При CENTRIO_FRAME сценарий проверяет сплиты под всплывающими окнами и после закрытия, расположение меню, управление тремя режимами и классическую раскладку. На Windows дополнительный тест WM_NCHITTEST отличает кнопки от области перетаскивания окна на масштабе 100%, 125% и 150%. Он запускает PowerShell только для окна созданного тестового процесса.

Сценарий guide имитирует событие завершения регистрации, проверяет первый запуск и повтор урока в двух интерфейсах. Сценарий profile проверяет кабинет и статистику на разных размерах окна.

Сценарии создают временные профили. Для проверки интерфейса в памяти используется тестовый доступ PRO. Платежи, авторизация в мессенджерах и синхронизация с сервером в эти проверки не входят.
