# Changelog

All notable changes to Centrio are documented in this file.

This is a **technical companion to the in-app changelog** shown in the "История изменений" (version history) popup (`#changelogPopup` in `index.html`, starting at line 654). That in-app popup is the authoritative, always-up-to-date source of what shipped in each version — entries below are transcribed from it verbatim (in Russian, matching the source) and kept in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format. When adding a new version to the in-app popup, add the matching entry here too.

The format is based on Keep a Changelog. This project does not currently follow strict Semantic Versioning (patch numbers are sometimes skipped or reused across build attempts), so version numbers should be read as chronological release identifiers rather than strict semver.

## [Unreleased]

## [4.0.0-beta.8] — 2026-12-22

### Исправлено

- В WhatsApp одно новое сообщение могло вернуть в счётчик десяток уже прочитанных. Исправили подсчёт в списке чатов и на кнопке «Вниз». После перезапуска Centrio тоже помнит, до какого сообщения вы дочитали.
- Во «Всех мессенджерах» чат открывается у первого непрочитанного сообщения. Когда появляется поле ввода, последнее сообщение остаётся на виду.
- Снова можно расшифровывать голосовые Telegram, даже если во вкладке Telegram открыта другая переписка. Если переключить чат, пока готовится текст, он не появится под чужим сообщением.
- Исправили переход из уведомления WhatsApp, когда переписка пропадала из списка чатов. По нажатию на цитату с фотографией Centrio точнее находит исходное сообщение.
- Если не удалось скачать файл из MAX, чат и черновик остаются на месте. Чтобы повторить скачивание, нажмите на файл ещё раз.
- Исправили загрузку пересланных файлов и выбор ролика в альбомах MAX. Если основная ссылка на видео устарела, Centrio пробует запасную.
- Исправили случай, когда нажатие на уведомление сворачивало сплит, хотя нужная вкладка уже была открыта в одной из панелей.

## [4.0.0-beta.7] — 2026-12-22

### Улучшено

- Во «Всех мессенджерах» проще читать длинную переписку. Если изменить ширину окна или дождаться загрузки фотографии выше по чату, сообщение перед глазами останется на месте.
- Папки, список чатов и панели в сплите плавнее меняют ширину. Когда вы отпускаете разделитель, он остаётся там, куда вы его перетащили.

### Исправлено

- Когда вы читаете переписку в общем списке, вкладки MAX, Telegram и WhatsApp сохраняют своё место. Запоздалый ответ больше не возвращает вас в предыдущий чат.
- Если один аккаунт отвечает медленно, остальные продолжают обновляться. После сна компьютера или смены сети Centrio проверяет новые сообщения и сохраняет черновик.
- В Telegram у каждой темы свой черновик. Сообщения, которые пришли во время загрузки чата и ещё не попали на экран, остаются непрочитанными.
- Если переключиться на другой чат во время выбора файла, вложение туда не попадёт. Если WhatsApp не подтвердит отправку, Centrio предложит проверить переписку перед повторной попыткой.
- В WhatsApp точнее открывается нужный чат из уведомления. Если сообщение пришло раньше обновления списка чатов, Centrio проверит список ещё раз.
- По нажатию на цитату Centrio подгрузит предыдущую часть переписки, если исходное сообщение чуть выше. В MAX исправили загрузку пересланных видео и длительность коротких роликов.
- При переключении голосовых сообщений ошибка старой записи больше не прерывает следующую. Centrio освобождает память от старых записей и аватарок исчезнувших чатов.
- Убрали лишнюю перезагрузку вкладки, если мессенджер уже открылся после сбоя.

## [4.0.0-beta.6.1] — 2026-12-21

### Добавлено

- Во «Всех мессенджерах» можно потянуть за границу папок или списка чатов. Для сплита и обычного окна Centrio запоминает ширину списка отдельно. Двойной щелчок по границе возвращает привычный размер.
- В интерфейсе 4.0 часто используемые инструменты поднимаются выше. Например, если вы каждый день открываете заметки, их значок появится на боковой панели. В небольшом окне ищите его в начале меню «…».
- Когда во вкладке из категории «Медиа» играет музыка или идёт видео, вверху появляется кнопка плеера. Можно поставить трек на паузу, продолжить воспроизведение или изменить громкость прямо во время переписки.

### Исправлено

- В пересланных сообщениях MAX во «Всех мессенджерах» теперь видны все видео, даже если в одном сообщении есть и фотографии. Нажмите на нужный ролик, чтобы открыть его прямо в чате. Если видео не загрузилось, Centrio оставит вас в переписке.
- Если для уведомлений WhatsApp выбраны «Все мессенджеры», Centrio учитывает идентификатор чата, когда WhatsApp его передаёт. Если точного совпадения нет, можно выбрать чат из списка. Открытый сплит и черновик сохранятся.
- Во «Всех мессенджерах» в ответах на фотографии в WhatsApp теперь видна подпись к снимку или слово «Фото». Раньше в цитате мог появиться длинный набор символов.

## [4.0.0-beta.6] — 2026-12-21

### Добавлено

- Из уведомления можно сразу перейти к сообщению во «Всех мессенджерах». Нажмите правой кнопкой на значок мессенджера и выберите этот режим в меню «Уведомления открывать». У каждого аккаунта своя настройка.

### Исправлено

- В WhatsApp и MAX при повторном открытии чата больше не приходится листать уже прочитанные сообщения, если счётчик обновился с опозданием.
- В сплите можно заменить соседнюю панель, не закрывая переписку во «Всех мессенджерах». Черновик и выбранная цитата останутся на месте.
- В MAX во «Всех мессенджерах» снова можно ответить на своё или чужое сообщение. Нажмите на него правой кнопкой и выберите «Ответить» или дважды щёлкните по сообщению.
- В режиме «Все мессенджеры» счётчики WhatsApp и MAX обновляются, когда вы дочитали чат до конца. Если в это время пришло новое сообщение, оно останется непрочитанным, пока вы его не увидите.

## [4.0.0-beta.5] — 2026-12-20

### Добавлено

- В сплите у каждой страницы появились свои кнопки «Назад», «Вперёд» и «Обновить». В узкой панели они собраны под многоточием. Меню открывается и правым кликом по заголовку, даже если сам документ перехватывает нажатие.
- Документ в отдельной вкладке можно обновить через меню его заголовка. F5 и Ctrl+R обновляют только ту страницу, в которой вы работаете. В отдельном окне файла команды «Назад», «Вперёд» и «Обновить» доступны и по правому клику на названии.
- В «Настройках» → «Все мессенджеры» можно выбрать общий фон и задать свой для Telegram, MAX, WhatsApp, VK и Instagram. Кнопка «Как у всех» вернёт общий фон.
- У фона «В цвет темы» рисунок и оттенки меняются вместе с интерфейсом. Ещё шесть новых фонов включают варианты с логотипами Centrio и MAX. Выбранные ранее фоны сохранятся.

### Улучшено

- На графитовой заставке при запуске свет проходит по граням объёмного логотипа Centrio. Точка рядом с названием повторяет цвет акцента интерфейса.

### Исправлено

- В интерфейсе 4.0 настройка плотности снова меняет размер значков и расстояние между ними. Выбранный мессенджер остаётся на виду и в длинной папке.
- В сплите фон переписки больше не выступает за скруглённый угол чата.
- При загрузке индикатор прогресса больше не идёт назад.

## [4.0.0-beta.4] — 2026-12-20

### Улучшено

- Вернули папки слева в режиме «Все мессенджеры». Если удобнее держать их сверху, выберите «Настройки» → «Все мессенджеры» → «Расположение папок».

### Исправлено

- Centrio дольше ждёт подтверждения доступа к VPN. Если список в подписке отличается от проверенного на сервере, приложение проверит соединение с вашего компьютера.
- Если выбранный сервер не отвечает, Centrio пробует вернуться к предыдущему подключению.

## [4.0.0-beta.3] — 2026-12-20

### Улучшено

- Больше места для мессенджеров. Когда вы уменьшаете окно, боковая панель переносит часть инструментов в меню «…». Разверните окно, и кнопки вернутся на место.
- Освободили верхнюю панель. Кнопки «Назад», «Обновить», «Вперёд» и управление звуком теперь в меню рядом с колокольчиком. Тему можно сменить в «Настройках» → «Внешний вид».
- Выровняли папки, пространства и мессенджеры. Если места мало, выбрать пространство можно одной кнопкой над списком.

### Исправлено

- Обновили значок MAX в списке, заголовке окна и папках. Если вы выбрали свою картинку, она останется.
- При уменьшении окна выбранный мессенджер остаётся на виду. Счётчик «99+» больше не перекрывает колокольчик.
- Если заметку не удалось сохранить, её текст остаётся в приложении при переключении панелей. Нажмите «Повторить» до выхода из аккаунта или закрытия Centrio.
- Нажатие на уведомление открывает нужный чат, даже если его панель свёрнута или вынесена в отдельное окно.
- Настройки снова реагируют на нажатия сразу после открытия из верхнего меню.

## [4.0.0-beta.2] — 2026-12-20

- Добавили MAX на заставку рядом с Telegram, WhatsApp и VK. В примере переписки появляются сообщения, а в списке задач — отметки о выполнении. Если в системе включено уменьшение движения, иллюстрация остаётся статичной.

## [4.0.0-beta.1] — 2026-12-20

Первый бета-выпуск Centrio 4.0. Для получения беты войдите в Centrio и откройте «Настройки» → «Система» → «Участвовать в тестировании». Для macOS предусмотрена ручная установка DMG.

### Добавлено

- В Centrio 4.0 можно собрать рабочее окно из переписок и инструментов. Откройте чат рядом с заметкой, вынесите список задач в соседнюю панель или оставьте на экране сразу четыре сервиса.
- Вверху появились три режима. «Чаты» оставляют одну панель, «Работа» возвращает рабочую раскладку, а «Обзор» открывает сетку из четырёх панелей. Плюс рядом с ними открывает ваши раскладки.
- В сплите теперь доступны «Все мессенджеры», заметки, задачи и пароли. Выберите содержимое панели через её заголовок. Чтобы поменять панели местами, перетащите заголовок.
- Двойной щелчок по заголовку разворачивает панель. Для мессенджера есть и отдельная кнопка выноса в другое окно. Чат можно вернуть на прежнее место.
- При первом запуске после обновления можно выбрать Centrio 4.0 или классический вид. Переключиться в любой момент можно в «Настройках» → «Внешний вид».
- После регистрации появился короткий урок. Выберите инструменты, настройте вкладки и попробуйте режимы на примере. Пройти урок ещё раз можно по кнопке «Настроить с подсказками».

### Улучшено

- Обновили заставку и тему Dock. Скругления теперь идут по внешнему контуру панели, а цвет полос прокрутки меняется вместе с темой.
- Убрали лишнее пространство между значками мессенджеров и плюсом. Кнопка у логотипа разворачивает боковую панель, а «…» открывает компактное меню рядом с собой.
- По колокольчику вверху и счётчику внизу открываются уведомления. Нажмите на показатель памяти, чтобы посмотреть, какие вкладки сейчас занимают больше всего ресурсов.
- Во «Всех мессенджерах» обновили список чатов и просмотр переписки. Если фотография собеседника загрузилась позже, она появится и в списке, и в заголовке. В чате снова можно сменить фон.
- В личном кабинете видны «Базовый», PRO и PRO Ultra. Сначала показана стоимость при оплате за год, включая пересчёт за месяц. Срок и тариф передаются на сайт при переходе к оформлению.
- График активности в личном кабинете подстраивается под высоту окна. В узких заметках инструменты переносятся на следующую строку.

### Исправлено

- Windows больше не принимает нажатия на «Чаты», «Работа» и «Обзор» за попытку перетащить окно. Режимы работают и со скрытыми вкладками.
- Разделители сплита не перекрывают настройки, меню и диспетчер вкладок. После закрытия окна можно сразу менять ширину панелей.
- Если мессенджер уже открыт рядом, нажатие на его значок переводит фокус в нужную панель. Исправили выбор чата вместо заметок и возврат из отдельного окна.
- Переключатели в уроке выровнены при разном масштабе. Настройки сохраняются даже при быстром закрытии окна. Автозапуск Windows меняется только по своей галочке.
- На заставке больше не видны названия ваших аккаунтов до ввода PIN.

## Предварительные сборки 4.0

### 4.0.0-preview.3
- Кнопки «Чаты», «Работа» и «Обзор» снова откликаются на нажатие, даже если вы скрыли вкладки и развернули окно на весь экран.
- В теме Dock вернули тёмное оформление первой версии Centrio 4.0. В сплите заголовок и чат образуют одну панель со скруглёнными углами.
- Разделители сплита больше не перекрывают настройки, меню и диспетчер вкладок. После закрытия окна можно сразу менять ширину панелей.
- Меню «…» открывается рядом с кнопкой. Развернуть панель мессенджеров можно кнопкой у логотипа Centrio. Убрали лишний отступ перед плюсом.
- Статистика в личном кабинете помещается в окне. В заметках и других инструментах полосы прокрутки теперь подстраиваются под тему.
- Настройки сохраняются, даже если вы сразу закрыли окно. Изменение темы и других параметров больше не затрагивает автозапуск Windows.
- После регистрации можно выбрать нужные инструменты, настроить вкладки и попробовать разные раскладки. Чтобы пройти урок ещё раз, откройте «Настройки» → «Внешний вид» → «Настроить с подсказками».

### 4.0.0-preview.2
- Уведомления снова под рукой. Нажмите на колокольчик вверху или на счётчик внизу. Обновили меню инструментов, нижнюю панель и диспетчер вкладок.
- Во «Всех мессенджерах» снова можно менять фон переписки. Если фото собеседника загрузилось позже, оно появится и в списке, и в открытом чате.
- При первом запуске можно выбрать Centrio 4.0 или классический интерфейс. Передумали? Откройте «Настройки» → «Внешний вид».
- Мессенджер можно вынести в отдельное окно и вернуть на прежнее место. Остальные панели останутся открытыми.
- В сплите снова работают кнопки в заголовке мессенджера. Если чат уже открыт рядом, нажатие на его значок слева переведёт вас в нужную панель.
- Панели плавнее разворачиваются и возвращаются на место. В новом интерфейсе снова видны фоны тем «Аврора» и «Время суток».

### Added
- В Centrio 4.0 Preview переработали окно, боковую панель и меню сплита. Вернуть классический вид можно в настройках внешнего вида.
- Переключайтесь между чатами, рабочей раскладкой и обзором. Перетащите панель за верхнюю полоску, чтобы поменять её местами с соседней, или разверните её на всё окно.
- В сплите можно открыть «Все мессенджеры», заметки, задачи и пароли. Например, оставьте переписку слева, а справа запишите договорённости и добавьте задачи.
- Для сплита достаточно одного мессенджера. Расположение инструментов и размеры панелей можно сохранить в пресете.

## [3.18.1] - 2026-12-19

### Changed
- В списке VPN теперь видно больше серверов. Флаги и пинг выровнены, а задержку личного сервера можно проверить нажатием на число.
- Во время проверки пинга серверы остаются на своих местах. Список сортируется, когда готовы все результаты.

### Fixed
- При замере пинга серверов Centrio приложение сначала устанавливает соединение, а затем сравнивает несколько ответов. Время запуска VPN больше не завышает пинг.
- Если сервер пропустил общую проверку, Centrio проверит подключение на вашем устройстве. Работающий VPN останется включённым.
- Если личный VPN не подключился, Centrio подскажет, на каком этапе возникла ошибка, когда причина известна.

## [3.18.0] - 2026-12-19

### Added
- В PRO Ultra и TEAM Ultra появились две вкладки VPN — «Серверы Centrio» и «Ваши серверы». Зелёная точка показывает, где вы подключены. Между списками можно переключаться без разрыва связи.
- Кнопка «Обновить список» заново загружает серверы Centrio. Проверить пинг можно отдельно, кнопкой со стрелками вверху.
- В меню Centrio в трее можно настроить PIN, заблокировать приложение, открыть настройки или выйти. Режим «Не беспокоить» включается на срок от одного до четырёх часов или до ручного отключения.

### Changed
- Если связь с сервером Centrio оборвалась, приложение попробует восстановить её. Повторную попытку можно отменить.
- Перед подключением мессенджеров Centrio проверяет, отвечает ли ваш VPN-сервер. Если локальный порт занят другой программой, Centrio выберет свободный.
- В компактном уведомлении рядом с кнопкой загрузок виден ход скачивания. Когда файл сохранён, из уведомления можно открыть папку с ним.
- PDF открывается по ширине окна. Если вы выбрали масштаб вручную, он сохранится при изменении размера окна.
- В просмотрщике документов обновили шрифты, вкладки, навигацию по страницам и поиск по тексту.
- Обновили значок Centrio на рабочем столе. В трее Windows он теперь чёрный на светлой панели и белый на тёмной.

### Fixed
- Если адреса серверов Centrio изменились, приложение запрашивает свежий список. Когда серверы недоступны, в панели VPN появляется подсказка.
- При подключении к своему серверу панель VPN больше не показывает одновременно таймер и статус «Отключён».
- Сохранённые и отменённые загрузки сразу исчезают из счётчика активных. После перезапуска прерванные загрузки больше не отображаются как активные.
- Режим «Не беспокоить» выключает звук и в отдельных окнах мессенджеров, даже если открыть их после включения режима.
- При блокировке Centrio скрывает историю загрузок, уведомления о сохранении и окно документов. После ввода PIN можно вернуться к документам без потери правок.
- Если открыть несколько документов подряд, медленно загружающийся файл больше не заменяет последний выбранный.

## [3.17.2] - 2026-12-13

### Changed
- Окно поддержки в приложении реже обращается к серверу: список тикетов опрашивается раз в 20 секунд только при открытой поддержке, раз в минуту при видимом окне и реже при свёрнутом, а открытая переписка опрашивается только пока её видно (было: раз в 20 секунд всегда, а переписка раз в 3 секунды даже после закрытия кабинета, около 3 000 запросов на человека в день).
- Тикеты: открытый список перерисовывается из того же ответа, второй запрос больше не делается.

### Fixed
- Карточка «Пробный доступ истёк» скрывается, пока оплачен PRO Ultra, и сразу после оплаты.
- «Все мессенджеры»: сбой одного мессенджера больше не мешает прочитать остальные; первый список рисуется, даже если один из мессенджеров не готов.
- Telegram: фото, присланные файлом без сжатия, в альбоме больше не помечаются видео; клик открывает фото крупно.
- MAX: счётчики непрочитанных «1K» и «12+» читаются как 1000 и 12, а не как 1.
- ВКонтакте: некорректный адрес чата не отправляет действие в беседу, открытую во вкладке.
- Расшифровки голосовых запоминаются отдельно для каждого чата.
- Чтение чата, который уже закрыли, не задерживает открытие следующего.
- Поиск по переписке не падает на тексте, у которого строчная форма длиннее (например «İ»).
- Память о каналах: названия вроде «constructor» больше не читаются как служебные свойства.

## [3.17.1] - 2026-12-08

### Added
- Новый тариф TEAM Ultra: место TEAM + VPN Centrio на 5 устройств каждому сотруднику, 688 ₽ в месяц за место (598 ₽ при оплате за год). У сотрудников VPN включается сам; в блоке команды видно «TEAM Ultra».

### Changed
- «Все мессенджеры»: фото и файлы в Telegram, MAX и ВКонтакте отправляются через сам мессенджер прямо в выбранный чат, без перехода вкладки на этот чат. Фото уходит как фото, остальное как файл, подпись идёт с первым; ответ на сообщение сохраняется.
- Telegram, группы с темами: кнопки тем показывают одну тему прямо в окне «Все мессенджеры», вкладка Telegram при этом не переключается. Сообщения и файлы уходят в выбранную тему, тема отмечается прочитанной отдельно. Создание и переименование темы относятся к открытой здесь группе.

### Fixed
- MAX: чат, который открыт во вкладке, но не открывался во «Все мессенджеры» («Чат ещё не открылся»), теперь находится: по адресу вкладки, по имени без учёта регистра и «ё», по полному списку чатов.
- Одно сообщение необычного вида больше не мешает открыть весь чат (Telegram, WhatsApp, MAX, ВКонтакте): оно пропускается, остальные показываются.
- ВКонтакте: беседа открывается, даже если ВК не отдал её карточку.
- Telegram, группы с темами: сообщение в теме больше не показывается ответом на первое сообщение темы.
- «Все мессенджеры»: чаты WhatsApp с голосовыми сообщениями снова открываются, а не останавливаются на «Чат пока не открылся». В выпускной сборке код сжимается, и функция, рисующая волну голосового, терялась внутри страницы WhatsApp; в обычной сборке ошибки не было, поэтому её не было видно при проверке.
- Telegram: названия тем и создание или переименование темы из «Все мессенджеры» снова работают (та же причина).
- MAX: фото в чате больше не пропадают и не загружаются заново по кругу, пока собеседник печатает или приходят новые сообщения. MAX при каждом обновлении чата даёт тому же фото новый адрес, теперь фото держится за сообщением.
- MAX: кнопка «Aa» у голосовых и кружочков снова показывает расшифровку MAX в новом режиме «Все мессенджеры».

## [3.17.0] - 2026-12-08

### Changed
- «Все мессенджеры» работают по-новому: чат открывается и пишется по данным самого мессенджера, а не через экран его вкладки. Вкладка мессенджера остаётся на своём чате, в ней ничего не щёлкается и не прокручивается. Telegram, WhatsApp, MAX и ВКонтакте.
- Чаты открываются за полсекунды; старые сообщения подгружаются прокруткой вверх; короткий чат прижат к полю ввода.
- MAX: ответы, правка, удаление, реакции, голосовые, видео и файлы работают без вкладки; жирный и другое форматирование отправляются как в MAX.
- Telegram: сообщения с форматированием и ответы уходят через сам Telegram; фото загружаются его собственным загрузчиком, самые новые первыми.
- WhatsApp: при открытии чата сами подгружаются последние сообщения, а не только одно; фото и файлы берутся из WhatsApp напрямую.
- ВКонтакте: переписка открывается и отправляется без перехода вкладки ВК на этот диалог.
- Чат, который мессенджер не узнал по названию (редкий случай в MAX), открывается по-старому, через вкладку.

### Fixed
- WhatsApp больше не перестаёт грузиться, пока открыто окно «Все мессенджеры».
- Фото догружаются быстрее; зависшая загрузка одного фото Telegram больше не держит остальные.
- Счётчик непрочитанных Telegram в левой панели больше не скачет (18 ↔ 1), когда во вкладке открыт чат.
- Команды: рабочие мессенджеры сотрудника больше не стираются из-за случайной ошибки сервера или слетевшего входа в Centrio — только если человека действительно убрали из команды или он сам вышел из аккаунта.

## [3.16.1] - 2026-12-08

### Changed
- «Все мессенджеры»: мессенджер, который ещё загружается, не пропадает из списка — видно, что он загружается, а при долгой загрузке появляется кнопка «Перезагрузить»; кнопки мессенджеров показывают кольцо или «!».
- Карточки «Открываем чат» и «Чат пока не открылся» читаются на любом фоне; из второй можно перезагрузить мессенджер или открыть его вкладку.

### Fixed
- После обновления зависшая на загрузке вкладка WhatsApp или Telegram перезагружается сама (один раз на первом запуске версии).
- Открытие чата во «Всех мессенджерах» не сбивает чат, открытый во вкладке самого мессенджера.
- WhatsApp: подгружаются старые сообщения; чаты без названия подписаны именем или номером.
- Чат с названием из одних смайликов открывается.
- MAX: сообщение из нескольких строк отправляется целиком; кружочки больше не подменяют друг друга.
## [3.16.0] - 2026-12-07

### Added
- Папки во «Всех мессенджерах» меняются местами перетаскиванием или пунктами «Переместить выше/ниже».
- MAX: кнопка «Aa» у голосовых и кружочков показывает расшифровку MAX.
- MAX: кружочки играют прямо в ленте (в покое меньше, при запуске плавно увеличиваются, кольцо прогресса, пауза кликом, чёткий кадр после просмотра).
- Telegram: «+» в ряду тем создаёт тему, правой кнопкой тему можно переименовать.
- «Сохранить как» открывается в последней папке (отключается в Настройки → Загрузки).

### Changed
- VPN в PRO Ultra: список серверов сразу из памяти (раньше около 9 с), подключение около 1,5 с, отключение около 0,2 с (раньше до 13 с); статусы «Подключение…», «Проверяем Telegram…», «Подключён · страна»; неработающие серверы скрываются автоматически; выбираются только серверы, через которые открываются Telegram и WhatsApp, серверы «Россия» убраны.
- «Все мессенджеры»: список не скачет и не пересобирается при открытии, счётчики непрочитанных верные.
- Вышедший из аккаунта мессенджер показывает плашку «Войти» вместо старых чатов.
- Фото загружаются сами («Фото загружается…») вместо «Нажмите, чтобы открыть фото»; картинки не прыгают при подгрузке.
- WhatsApp: чёткие фото вместо размытых превью, волна у голосовых, картинки-файлы открываются в просмотре фото с «Сохранить как».
- Обновлены Electron и pdf.js; на Linux включена песочница Chromium; токены больше не пишутся в логи.

### Fixed
- Чёрный экран при подключении VPN: теперь заставка «Подключаем VPN…».
- Понятная ошибка «Нет связи с сервером Centrio» вместо технической, когда сервер недоступен.
- Закреплённые чаты не висят сверху общего списка.
- MAX: смайлики и стикеры не показываются как фото; правильное время; аватарки не пропадают; длинные сообщения из нескольких абзацев правятся целиком; свой отправленный файл открывается; удалённые сообщения пропадают из ленты.
- Telegram: в названиях тем вернулись смайлики, дата не прилипает к названию; кнопка «вниз» в каналах доводит до последнего сообщения.
- Крестик в окне PDF закрывает окно целиком.

### Security
- Вход через Telegram: закрыта подмена адреса возврата и XSS на странице входа.
- Возврат оплаты снимает PRO; поддельные уведомления об оплате ничего не начисляют; повторное зачисление исключено.
- Загрузка аватаров принимает только картинки; усилены проверки входа через Google и Яндекс и сессий.

## [3.15.2] - 2026-12-02

### Fixed
- Исправили замер пинга в Centrio VPN. Рабочие серверы реже остаются без результата, если отвечают чуть дольше.
- Пока идёт проверка, стрелки обновления вращаются, а рядом с каждым сервером появляется кружок. Как только сервер отвечает, видно его пинг.
- Можно переключаться между серверами, пока замер продолжается.

## [3.11.0] - 2026-11-29

### Added
- Left panel redesign: labels, account card with the plan and its end date, animated collapse (FLIP + width), a handle drawn in the panel's own background (a clone of the theme effect layer in themes with effects), workspaces as one widening window with unread counters.
- Settings → «Панели» (left panel, top strip, right panel, split focus); «Панель ПРО» section folded into it.
- Settings → «Расширения» rebuilt: tool list and panel list with switches and «Настройки»: spell check (ru/en, own words), translation, currency and calculator (Bank of Russia rates), timer, unit converter, colour tool; Tasks, Notes, Quick replies and Password manager are switched there (on by default).
- Right-click in a text field: «Перевести» (language chosen in the card, «Вставить вместо») and «Исправить ошибки» (own nspell dictionaries, ru and en; also offered when the focused field is not editable for Chromium, like MAX); both appear when the field has text.
- Eyedropper: own round loupe over a picture of the window (IPC eyedropper:capture), HEX copied, card with HEX/RGB/HSL; the system EyeDropper is the fallback.
- Ctrl+K answers: sums, money at the CBR rate, units, colours, timers, «пипетка»; an empty window lists what can be typed.
- AdBlock: EasyList, EasyPrivacy and RU AdList (about 100 thousand domains and per-site hiding rules), refetched when a day old (checked at start and every 3 hours).
- PDF reader tabs in one window (up to 12; Ctrl+W, Ctrl+T, Ctrl+Tab).
- Version card with «Проверить обновления»; downloads and VPN windows redesigned.

### Removed
- Chrome Web Store extensions and the «Тёмная тема» site extension (main/services/extensions.js, main/ipc/extensions.js); the app themes stay. The old Google translate window.

### Fixed
- Handle of the left panel disappearing on hover; plan not shown in the expanded panel; VPN server list scrolling the whole window.
- The page menu offered no writing tools in MAX.
- «Добавить в словарь» also feeds Centrio's own dictionary.

## [3.10.2] - 2026-11-26

### Added
- В «Всех мессенджерах» PDF, Word и картинки открываются по клику прямо во встроенном просмотрщике Centrio: без окна сохранения и без записи в загрузки. У файлов появились цветные значки по типу.
- Документы из ВКонтакте (PDF, Word, картинки, отправленные файлом) открываются во встроенном просмотрщике, а не на странице ВК, в отдельном окне или во внешнем браузере.
- Файл Word в просмотрщике можно сохранить как Word. Раньше «Сохранить как» предлагало только PDF, сделанный из него. Теперь в окне выбора есть «Документ Word» и PDF.
- В заметках слова правятся прямо с форматированием (жирный, курсив, подчёркнутый, зачёркнутый) без лишних значков при наборе. Папки можно перетаскивать вверх и вниз и переименовывать карандашом.
- В Диспетчере вкладок строка «Сам Centrio, окна и службы» разбита на части: окно Centrio, видео, страницы внутри вкладок и службы. Так видно, что занимает память на слабом компьютере.

### Fixed
- Выбор подсказки орфографии заменяет слово, а не оставляет опечатку.
- Порядок вкладок и разделители в боковой панели больше не сбрасываются после перезапуска, если часть сервисов выдаёт команда.
- Во «Всех мессенджерах» длинное сообщение в MAX снова можно править и удалять.
- Во «Всех мессенджерах» кнопка «вниз» подтягивает самые новые сообщения, а не останавливается на прошлом дне.
- Во «Всех мессенджерах» переписка больше не прыгает: место чтения держится по верхнему сообщению, видео сразу занимает своё место и не «скачет», когда приходит кадр.
- Во «Всех мессенджерах» видео из WhatsApp, которого уже нет на сервере, сразу сообщает об этом, а не ждёт и не перекидывает во вкладку.
- Заметка, отправленная в чат, сохраняет абзацы; если файлы ушли, а слова нет, возвращаются только слова. Названия тем больше не начинаются с лишней буквы-значка.
- PDF, у которого в названии нет расширения, тоже открывается во встроенном просмотрщике.
- Список активных экранов не прокручивается наверх при обновлении.
- Загрузка сборок на сервер при выпуске продолжается с места обрыва, а не срывает выпуск.

## [3.10.1] - 2026-11-22

### Added
- Word files (.docx) open in the built-in reader like a PDF: the file is drawn in a hidden window (docx-preview, strict CSP, sandbox), turned into a PDF and shown with pages, zoom and search; the original stays next to it («Открыть в Word»); a file that cannot be drawn opens in the system program (main/services/docxToPdf.js). The setting is now «PDF и Word».
- A download is visible: «Скачивается «имя»: N%» with a bar, several files at once, «Открываем «имя»…» when a file goes to the reader (shared/download-progress.js, renderer/save-toast.js).
- Double-sided printing in the reader, remembered between documents (duplexMode longEdge); a close cross in the reader's panel.

### Fixed
- The quick-replies list and every other right-hand panel did not scroll with the mouse wheel: the dimming layer was measured while the panel was still opening and covered it (ResizeObserver on the content area).
- The «Файл сохранён» message never appeared: the renderer handler took an event argument the bridge does not send.
- Changing the theme could leave dark text on a dark ground: the adaptive theme read the page colour late and laid it over the chosen light theme; settings are now applied before the save answers, and transitions are off while the theme switches.
- Copy / Paste / Cut / Select all / Undo / Redo in the page menu focus the tab first, so «Вставить» works after Telegram's own «Копировать».

## [3.10.0] - 2026-11-21

### Added
- Team accounts with a login and a password instead of an email (3.10): the owner or an admin creates them on the team page, one by one or a list of up to 30 (the site tells why an email is better and keeps «Всё равно создать без почты»); logins are suggested from the names, passwords are generated, both can be edited; shown once, copy or CSV. Server: User.login (unique), a stand-in address `<login>@login.centrio.invalid` that no letter is ever sent to, places counted under a lock on the organization row.
- Sign-in by login in the app and on the site (a field without «@» is a login; 10 wrong passwords per login close it for 15 minutes); «Логин: …» in the profile and the «Привяжите почту» card (a code to the mailbox, then the real email replaces the stand-in; the login keeps working) (renderer/login-account.js, shared/login-account.js).
- Invitations by email for a list (up to 30), a result for every address, «Отправить ещё раз» (a new link, the old one stops), reset of a password by the manager for an account without an email; removing such an employee closes the account.

### Fixed
- «Сохранить изображение» in the page menu worked never since 3.5.0: the window read `.success` from a plain path string and quietly returned, so no file was ever written. The main process now gets the picture itself (main/services/imageSave.js): a data: address, the address over the tab's own session (cookies, no CORS), the page for blob:, a canvas, or a picture of the element on screen as the last way; the file gets its REAL extension from the bytes (a .jpg that held a WebP is saved as .webp) and a name that does not overwrite.
- A picture the browser did not report as one (canvas, CSS background, one under a layer) now gets the item too: the page is asked what is under the pointer.
- Every outcome is said in the window (renderer/save-toast.js): «Картинка сохранена: name — Показать в папке» or why not, in 7 languages; the files a messenger downloads on its own (Telegram «Загрузить», a file from a chat) get the same message when they end. The channels used are in the preload lists (a missing one answered `blocked_channel` and did nothing).
- Check before a release: scripts/image-save-check (13 kinds of pictures, 5 runs, 65 of 65).

## [3.9.2] - 2026-11-19

(3.9.1 was only a test version, 3.9.1-beta.1…3; this release holds everything of it.)

### Changed
- The context menu of a tab is rebuilt: the name of the tab, two rows of three icon tiles (reload, sound, window / microphone, camera, keep awake), then grouped rows of one height; coloured from the theme, short labels in 7 languages (index.html #contextMenu, styles-371.css, locales ctx.tile*).
- A PDF opens fitted as a whole page, not by width (pdf-viewer/viewer.js).

### Fixed
- The Войти button of Mail.ru (sign-in popup of VK ID, id.vk.ru) opens in the app's own sign-in window (the same chrome as Google/Yandex) instead of the system browser; the hops through VK hosts do not close it early and the tab follows to the site when it ends (shared/site-families.js `isVkIdPopupFor`, registerAppEvents.js, main/ipc/window.js).

## [3.9.1] - 2026-11-19 (test versions only)

### Fixed
- «Все мессенджеры»: the unread count of a MAX chat is read from the round `counter` of the row (MAX stopped drawing it in a text of class text--20): no counters were shown (Oleg, 3.9.1-beta.2). The older place is still read first (renderer/all-inbox/adapters.js, `__mxUnread`).
- The log tells what is sent to the system browser and from where ([external-open], the address without its query).
- The sign-in of Mail.ru (through VK ID: e.mail.ru → login.vk.com → account.mail.ru → id.vk.ru) and of Tilda (tilda.cc) was sent to the system browser by the tab's «other site» rule and by the team's strict-mode lock. shared/site-families.js holds the exact sign-in hosts of identity providers and the sites' second own domains, and both places use it.
- The per-tab microphone and camera switches (3.9.0) were never saved: `mediaPermissions` was missing from ALLOWED_STORE_ROOTS (main.js), from the window's hydrated keys (renderer.js) and from the profile keys (main/ipc/profile.js), so the click was thrown away in silence and the menu said «on» again after a restart.
- The drag handle of a split divider: in the card themes a rule for the vertical bar was stronger than the one for the horizontal bar, so a divider lying across the window wore a bar standing along it. The grip size now comes from two variables the horizontal divider swaps; the grip is a visible pill at rest, lights up with a glow and a line along the divider under the pointer and while dragging (styles.css).
- A team's own logo is not turned black in the light theme (styles-371.css).
- «Все мессенджеры»: the history of the open chat is remembered (renderer/all-inbox/history-memory.js): the messenger's page keeps only a window of it and dropped the newest messages when earlier ones loaded, so the list jumped and never reached further back. The tab is brought back to its newest messages when the person is at the newest ones.
- MAX list is read with the folder «Все» chosen in the tab (a folder chosen there cut the chats of the others).
- A file saved from a conversation is entered in the downloads list, its folder is made if gone, the message names the folder.
- A MAX edit the messenger did not take is cancelled and said to have failed; the field leaves the editing before the next message.
- Telegram topic names come from the name element, not the first letter of the row.
- Notes: the list on screen is refreshed underneath on account revalidation instead of being wiped (renderer/notes-cache.js).

### Added
- Team look (owner's «Управление»): any theme of the program for all employees and the name of the program, shown with the team's logo instead of «Centrio» in the title bar, the start screen and «О программе» and in the window title (shared/org-brand.js cleans and cuts the name to 24 visible characters everywhere; renderer/org-branding.js applyBrandName).
- The card of a chat for MAX and WhatsApp (header click): name, kind, members, description, number, own link.
- A video inside a Telegram album has a play button with its length and plays on a click.

## [3.9.0] - 2026-11-19

### Added
- PDF reader (pdf-viewer/, main/services/pdfViewer.js): a PDF a messenger downloads, or a link to one, opens in a window of Centrio drawn by pdf.js: thumbnails and outline, zoom (buttons, Ctrl+wheel, fit width / whole page), rotate, search with highlight, print, «Save as…», open another file or drop one on the window, password-protected files. Setting «PDF — во встроенном просмотрщике» in Settings → Downloads (default on).
- «Add text» in the reader: any text in a font, size, colour and style of choice, placed on a page, moved, resized and removed; written into a copy of the file when saved (the original stays).
- Microphone and camera switched on and off per tab (tab context menu); applied to the next call (shared/media-permissions.js, registerAppEvents.js).

### Fixed
- The check for updates (version history window and settings) said «Проверка выполнена» whatever the answer was. Now it says plainly «Обновлений нет, у вас последняя версия X» or «Найдена версия X, скачиваем» (main/ipc/updater.js, renderer.js, 7 locales).

## [3.8.8] - 2026-11-17

### Fixed
- The version history window closed at once on a click on a version or a filter: it redraws its buttons, so the clicked one was already out of the page when the «click outside closes» check ran; the check now uses the path of the event (renderer.js).

### Changed
- The row of topics of a Telegram group («Все мессенджеры») has no scroll bar any more: it moves with the wheel or a drag, and the faded edge shows that there is more on that side; the chosen topic is brought into view (chat-view.js, styles-all-inbox.css).
- The update strip («Centrio X готова» / «Перезапустить») is a floating glass pill of the theme with an accent button instead of a flat band with a white button (styles-cloud.css).

### Added
- «Все мессенджеры»: a click on a reaction under a message (a channel post too) puts the same reaction or takes it off, like in the messenger itself (message-view.js `data-e`, chat-view.js).

## [3.8.7] - 2026-11-17

### Fixed
- The cabinet (account window) no longer opens a second time by itself when it is closed while the account data is being refreshed: the refresh opened it again when the answer came (cloud-bind.js: the profile is drawn again only if it is still open). The version history window has the same dimming as the cabinet.

### Added
- The «История изменений» window is new: the versions with their dates on the left, the chosen version on the right with its highlights (optional, `data-hl` on a version in index.html), the chips «Новое» / «Исправлено» and the list. It is built from the lists already in index.html (a line's group is told by its first word), icons are one colour, coloured emoji are taken out of the text, the text is white (renderer/changelog-parse.js, changelog-window.js, styles-changelog.css).
- «Все мессенджеры» / Telegram: a group with topics has a bar of topics under the header («Все» and each topic with its unread count); a topic opens on its own and the message field writes into it. The list is read from the topics panel of the tab (opened for a moment and closed), a topic is opened by its id (Oleg: «каналы с темами не поддерживаются»).
- «Все мессенджеры» / Telegram: a voice message has an «Aa» button: Telegram's own «Расшифровать звук» is pressed in the tab and the text it gives is shown under the voice message (not available for every account); the text is not read a second time as the message's words.
- «Все мессенджеры»: a Telegram person or bot has a card on a click on the header, like a channel: name, number or address, what they wrote about themselves, link.
- Windows from the owner inside the app (admin → «Окна в приложении»): title, text, picture, button (link or the plans window), promo code, themes; for everyone, people without an account, with an account, FREE, PRO, TEAM, testers or named people; schedule; numbers (seen, clicked, closed, reopened). Shown once until closed; during a promotion the logo wears a Santa hat and a click on it brings the window back.
- Notes: bold, italic, underline and strikethrough in the text of a note (buttons and Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+X); kept as plain marks (**bold**, *italic*, ++underline++, ~~strike~~) and shown formatted when the field is not being typed.
- Notes: «Отправить в чат» — the words and all the pictures of a note go into the message field of the chat picked next in «Все мессенджеры».
- Notes: a note that could not be made says so on the screen.

### Changed
- «Все мессенджеры»: a web link in a conversation opens in a window of Centrio (the messenger's own session) instead of the browser; mail, phone and any failure still go the old way (Oleg, 2026-11-15).
- «Все мессенджеры»: a click on a file in a conversation downloads it through the messenger's own downloader (Telegram, MAX, WhatsApp) and offers to save it; when that is not possible the tab opens as before.
- «Все мессенджеры»: a click on the header of a Telegram channel or group opens its card: what it is, how many people, its description and public link, with a way to open it in the messenger.
- «Все мессенджеры»: the notes column beside a chat has a draggable edge; the width is kept, a double click brings back the usual one.

### Fixed
- «Все мессенджеры» / WhatsApp: voice messages and pictures work again — WhatsApp's newer download manager refused every file given without its type as «application/octet-stream», so the type is now passed (Oleg, 2026-11-17). Pictures sent together (an «album» in WhatsApp's store, with no file of its own) are read picture by picture and show as an album; a round video message (ptv) is a video drawn round, it was skipped before.
- Notes window: a new note is in the list beside the editor at once (the list was not drawn again after creating), and the card's title and preview follow what is typed, changed in place so a click under way is not lost (Oleg: «создаю заметку — ничего не происходит», «клик по другой — ничего»).
- Cloud sync: a tab that this computer already has (same address and name) keeps its own id when the cloud copy is applied, so a messenger is not signed out everywhere when the other computer made its tabs on its own (a TEAM administrator, 2026-11-17).
- «Все мессенджеры»: a file from a conversation goes to the folder of Settings → Downloads when one is chosen and «ask where to save» is off (it always asked; Oleg, 2026-11-17).
- Notes: a note sent to a chat keeps bold, italic and strikethrough in Telegram and WhatsApp (marks are rewritten for the chat chosen; other messengers get the words alone; underline has no mark in either).
- Notes: the «Заметки» button on the right bar closes the notes window when pressed again.
- Folders made by the team owner: the right-click menu (and «⋯» in the folder card) now offers mute and colour for the employee or administrator; rename, icon and delete stay owner-only; in the strict mode the menu stays closed.
- «Все мессенджеры»: a search that finds nothing says so (it raised an error and left the list empty).
- «Все мессенджеры» / MAX: groups are in «Группы», not in «Личные», and their line in the list shows the author and the words.
- «Все мессенджеры» / Telegram: a message with a `code` fragment no longer stays as «не отправлено» next to the delivered one.
- «Все мессенджеры»: the light theme (the wallpaper, the header, the grey lines), the keyboard ring, Esc on the channel card, no gap beside the notes column, notes open as a window in a narrow window.
- Notes: the question about deleting a note and the right-click menu opened behind the notes window; they are above it now (Oleg, 2026-11-13).
- «Все мессенджеры» / Telegram: earlier messages load again when the conversation is scrolled up (the newer Telegram page keeps its message list in a block of another name).
- «Все мессенджеры» / Telegram: a photo the page still holds as a small preview (blurred when stretched, seen in channels) is asked from Telegram at its largest size.
- «Все мессенджеры» / MAX: a message edited once could not be edited again, and «Изменить» disappeared: MAX writes «ред. 22:17» under an edited message and the time was read as empty.

## [3.8.6] - 2026-11-16

### Fixed
- The shared VPN proxy is now applied to messengers assigned by the team owner as well, not only to the ones added by hand.

## [3.8.5] - 2026-11-16

### Fixed
- A team administrator now receives the workspaces and folders the owner arranged for them (the structure sync used to skip owners and admins alike), so assigned messengers land in their folders.
- Gmail and other sites that show an advertising/landing page with a visible «Войти» button are no longer reported as signed in.

## [3.8.4] - 2026-11-16

Всё из бета-версий 3.8.3-beta.1…9 (папки, реакции, правка и удаление, форматирование, WhatsApp, кружки и видео, заметки рядом с чатом — см. записи ниже) плюс:

### Added
- Сплит: «Своя раскладка» — редактор делит окно на блоки (вправо или вниз, до шести), потом границы двигаются мышью (renderer/split-tree.js, дерево разрезов). Раскладка запоминается между запусками (store customTreePref, split.saved.tree) и входит в пресет (preset.tree).
- Новое окно выбора раскладки: плитки с мини-схемами, число блоков в углу.

### Changed
- Раскладка «1 сверху, 2 снизу» убрана из окна выбора; сохранённые пресеты с ней открываются как раньше.

### Fixed
- Telegram: несколько файлов, присланных вместе, — отдельные сообщения (раньше читался только первый); карточка незнакомца вверху чата — строками.
- Telegram: опросы в новой вёрстке и темы форум-групп (плашка темы перед сообщением).
- Сайт: версия указана только на странице загрузки, ссылки на скачивание ведут на api.centrio.me/dl/*.

## [3.8.3-beta.9] - 2026-11-13 (тестовая, только «Друзья Centrio»)

### Fixed
- WhatsApp: форматированные сообщения задваивались — отправляемое сверяется по простому тексту.
- Правка сохраняет форматирование: поле получает текст с метками; Telegram — editMessage с entities, MAX — набор клавишами.
- WhatsApp: файл — mediaBlob, затем downloadAndMaybeDecrypt (как сам WhatsApp), затем просьба телефону; старые фото докачиваются в фоне.
- MAX: кружки — плеер вкладки заглушён и на паузе, берётся и blob:, кадр запоминается; кружок рисуется кругом.
- Вложения — рядами (flex-wrap), а не одной строкой с прокруткой.

### Added
- Фильтр «Неотсортированные» (чаты вне своих папок).
- Окно заметок колонкой рядом с открытым чатом (.notes-window.is-docked).

### Changed
- Счётчик у «Все» убран (дублировал «Непрочитанные»).

## [3.8.3-beta.8] - 2026-11-13 (тестовая, только «Друзья Centrio»)

### Fixed
- Тройной сплит: switchTab в сплите клал мессенджер в зону и не менял activeTabId — окно чата сразу закрывалось (MAX, WhatsApp). В сплите вкладка держится невидимо под окном (inbox-chat-host), окно закрывается по centrio-switch-request.
- Во вкладке не тот чат: автоповтор открытия до 3 раз (второй — без запомненного адреса).
- WhatsApp: полная картинка и голосовые/видео из хранилища WhatsApp (__waFile: resumeRemoteUpload для NEED_POKE + downloadMedia).
- MAX: кружки — пустой canvas не даёт чёрный овал, проигрывание в окне (нажатие videoMessage, currentSrc).

### Added
- Форматирование: поле (Ctrl+B/I/U, Ctrl+Shift+X, меню), отправка — TG и MAX набором с клавишами (зачёркнутый в TG — набранным «~~»), WA — *_~; входящее форматирование (__ciMarked, fromWhatsApp).
- Заметка из сообщения с картинками; заметки в правой панели рядом с открытым чатом.

## [3.8.3-beta.7] - 2026-11-13 (тестовая, только «Друзья Centrio»)

Две проверки тестировщиками (дизайн, работоспособность, скорость; затем удобство, внешний вид, баги режима).

### Fixed
- Действия в окне чата привязаны к чату, в котором начаты (stillHere(w, cur)): подпись к файлу, текст, правка, удаление, реакция не уходят в открытый позже чат.
- Устаревшее открытие чата отменяется (openToken): закрытый сразу после клика чат не открывается сам; быстрый второй клик побеждает.
- Ответ чтения прежнего чата не рисуется в новом; один пустой заголовок не стирает переписку (два промаха подряд).
- Вопрос об удалении закрывается при смене чата; Esc закрывает только его; Esc/Ctrl+F относятся к открытому чату при фокусе на странице.
- Пустой чат — «Сообщений пока нет» (lastSig = null); не открылся за 10 с — «Чат пока не открылся» + «Открыть в мессенджере».
- Кнопка «вниз»: новыми считаются только сообщения ниже последнего виденного.
- WhatsApp: документы ждут загрузки до 2 мин (раньше 2,5 с → повторная отправка, дубль).
- MAX: непрочитанные ниже первого экрана — обход считает чаты этого обхода, а не весь кэш (останавливался после 200); одинаковые сообщения нумеруются от последнего.
- Спящие и перезагружающиеся вкладки держат свои чаты в списке; строгий режим TEAM — только рабочие мессенджеры.
- Поле ввода: отправка в одном чате не блокирует другой; курсор в поле при открытии.
- ВК: зависший запрос не замораживает список (busy ≤ 20 с).
- Заметки: правки копятся в один патч (notes-save-queue.js), подпись «Сохранено» на своём таймере.
- Бета-канал выключается без перезапуска, если тестировщика убрали из списка.
- Выход из аккаунта Centrio стирает названия чатов, сохранённые режимом в localStorage.

### Changed
- Окно чата появляется сразу по клику; ошибки — словами (тост); папка удаляется после вопроса.
- Внешний вид: карточка вопроса об удалении, тост, красное «Удалить», заглушка фото без картинки, реакции и время в одной строке, «Переслано от» на своих сообщениях, фон в светлой теме, непрозрачные пузыри в «Авроре», «Непро-читанные» с переносом.
- Скорость: аватарки списка — один раз за сессию (list-memo.js), общий список — одно слияние за опрос, опрос реже без фокуса и стоп в трее/свёрнутом окне (window-attention.js, сигнал window-focus из main), «Аврора» без анимации box-shadow (рендерер 4–5% → 1,2%), язык в main кешируется.
- Тексты: «ПРО» везде в русской версии, «Centrio Ассистент».

## [3.8.3-beta.6] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Fixed
- WhatsApp: ответ на сообщение (chat.composeQuotedMsg); MAX: цитата ответа читается (.bubbleContent .link > .mark).
- Тройной сплит: окно чата перекрывали #splitZones (fixed, z-index 99999) — пока окно открыто, слой сплита скрыт (body.all-inbox-chat-open).
- История: чтение берёт 120 последних, каждая прокрутка вверх +80 (до 1000, LIMIT_HELPER); OLDER у MAX ставит список ровно в 0 — раньше над первым сообщением была строка даты и MAX не догружал.
- MAX: видео — тип «video», обложка из poster, длина, проигрывание по currentSrc плеера MAX; кружки — кадр с canvas.
- Telegram: видео берётся appDownloadManager.downloadMedia целиком (fetch потоковой ссылки давал 206 и 512 КБ — ролик прыгал в конец); предел 100 МБ, ожидание 2 мин.
- Telegram: альбом выше края окна — рамка считалась от 0 (maxY = 0 при отрицательных координатах) и превращалась в «простыню».
- WhatsApp: картинка старого сообщения из хранилища (mediaData) или миниатюра m.body, когда страница её не нарисовала.

### Added
- Заметки: копирование картинки — кнопка на миниатюре, правый клик, Ctrl+C в просмотре.

## [3.8.3-beta.5] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Fixed
- Подтормаживание при наборе: список рисует по 120 строк (догружает при прокрутке), счётчики папок за один проход; было до 14 подвисаний за 15 с (до 0,38 с), стало 3 по ~55 мс, нажатие клавиши ~1 мс.
- Реакция видна в момент нажатия (quick-reactions.js), патч только строки реакций сообщения; Telegram перечитывает реакции сразу; MAX — снимок картинки заново при смене числа/«ваша».
- Значок смайликов в поле ввода: картинки эмодзи носили тот же класс .aic-emoji → теперь .aic-emo-img.

## [3.8.3-beta.4] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Added
- WhatsApp: реакции из C.Reactions и через WAWebSendReactionMsgAction (повтор снимает), правка WAWebSendMessageEditAction (15 минут), удаление у всех (WAWebRevokeMsgAction.sendRevoke) и у себя (Cmd.sendDeleteMsgs), «Файл» — документом через WAWebPrepRawMedia({ asDocument }) и all-inbox:read-files.

## [3.8.3-beta.3] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Fixed
- WhatsApp: все чаты (WA_ALL_CHATS = 1500, архив), чат с самим собой без даты; нескачанные фото/видео докачиваются (msg.downloadMedia) — вместо размытого превью настоящая картинка.
- Telegram: эмодзи-статус у имени (video в .emoji-status) делал текстовое сообщение «видео»; статус — картинкой у имени (authorBadge).

### Changed
- Логотип компании TEAM (org-branding.js) скругляется (img.is-org-logo, 22%).

## [3.8.3-beta.2] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Added
- Колонка папок слева от списка (folder-rail.js) со значками и счётчиками; переключатель «Автофильтры» в настройках режима (store allInbox.autoFilters).
- Эмодзи мессенджера: картинки Telegram (web.telegram.org/k/assets/img/emoji) и MAX (st.max.ru/emojis) в тексте, крупных эмодзи, реакциях и панели (emoji-images.js).
- Меню сообщения: копировать/сохранить картинку (all-inbox:save-picture), задача на сегодня и заметка из сообщения (событие all-inbox-make), удаление своего сообщения (Telegram deleteMessages, MAX — меню и его вопрос «Удалить у всех?»); меню поля ввода.

### Fixed
- Реакции не были видны: Telegram — из данных сообщения, MAX — картинка с холста; timeline выбрасывал реакции без текста эмодзи.
- Сообщение из одного эмодзи (Telegram emoji-big) было пустым местом.
- Ответ в MAX — через его меню «Ответить».
- «Изменить» только в пределах срока правки (edit-window.js: Telegram 48 ч, MAX 7 дней).
- Все чаты Telegram из хранилища и архива (TELEGRAM_ALL_CHATS = 1500), аватарки — первым 150.
- Подсветка найденного в названии на выбранной строке.

## [3.8.3-beta.1] - 2026-11-12 (тестовая, только «Друзья Centrio»)

### Added
- «Все мессенджеры»: свои папки (renderer/all-inbox/folders.js, folders-ui.js; хранятся в store allInbox.folders, по профилю).
- Реакции и редактирование своих сообщений в Telegram (его appReactionsManager/appMessagesManager) и MAX (его меню по правой кнопке; список реакций из настройки MAX «reactions-menu»).
- «Фото · Файл» для картинок: двухшаговое перетаскивание (all-inbox:drag-start / drag-finish) и выбор зоны мессенджера («без сжатия» / «быстрым способом»).

### Changed
- Чат с непрочитанными открывается на первом непрочитанном (first-unread.js) под полосой «Непрочитанные сообщения».

### Fixed
- Группы MAX запоминаются по «… участников» в шапке и попадают в «Группы».
- Раздел store «allInbox» не гидрировался: выключенный режим включался после перезапуска.

## [3.8.2] - 2026-11-12

### Added
- «Друг Centrio»: в Настройки → Система галочка «Участвовать в тестировании» — обновления чаще, новые функции первым, в тестовых версиях возможны ошибки. Тестировщики (отметились сами или добавлены владельцем) видят в профиле значок «Друг Centrio» и получают одноимённую ачивку.

### Changed
- Утренняя сводка подробнее: по каждому сервису кто писал, сколько раз и последнее сообщение; «Чего хотят клиенты» (ПРО) разбирает эти сообщения с ассистентом.

### Fixed
- Утренняя сводка: название мессенджера больше не повторяется вместо имени отправителя.
- «Все мессенджеры»: картинки в MAX уходят сразу (MAX теперь держит перетащенный файл в поле до «Отправить»).
- «Все мессенджеры»: курсор остаётся в поле ввода после Enter; переписка не дёргается при наборе в несколько строк.
- «Все мессенджеры»: каналы MAX попадают в «Каналы».

## [3.8.1] - 2026-11-12

### Added
- Бета-тестирование: постоянные клиенты из списка владельца (`data/beta-testers.json` на сервере, поле `betaTester` в `/api/auth/me`) читают канал `beta*.yml` и получают тестовые версии раньше всех. Тег `v*-beta.*` выкладывает только `beta*.yml`; обычный выпуск копируется и в `beta*.yml`, если он новее того, что у тестировщиков.

### Fixed
- «Все мессенджеры»: каналы MAX показываются со своими названиями, а не цифрами, и открываются по клику.
- «Все мессенджеры»: у чатов MAX видно последнее сообщение, если это фото, файл или стикер.
- «Все мессенджеры»: если мессенджеры не помещаются в строку вверху, по краям появляются стрелки — видно, что дальше есть ещё.

## [3.8.0]

- Новое в ПРО, альфа-версия: «Все мессенджеры». Чаты Telegram, WhatsApp, MAX, ВКонтакте и Instagram в одном списке, свежие сверху, и переписка в окне Centrio: читайте, отвечайте, отправляйте файлы и эмодзи, не переключая вкладки. Фильтры «Непрочитанные», «Личные», «Группы», «Каналы», поиск по чатам и по каждому мессенджеру отдельно.
- Новое: в окне переписки голосовые играют прямо в чате с настоящей волной, фото открываются в просмотрщике со стрелками, Ctrl+F ищет по переписке, а набранный и не отправленный текст ждёт черновиком у своего чата.
- Новое: прочитанное в окне Centrio становится прочитанным и в самом мессенджере. Опросы Telegram и ВКонтакте можно проголосовать прямо в окне Centrio.
- Новое: фоны переписки — узоры, как в Telegram и WhatsApp. В списке видно «печатает…», упоминания «@» и черновики.
- Режим «Все мессенджеры» включён по умолчанию, у него свой раздел в настройках, там же его можно выключить. Значок «α» рядом с названием — режим в альфа-тестировании: наведите на него и нажмите «Оставить отзыв», откроется новое обращение в поддержку.
- Новое: тихие часы для личных мессенджеров. В Настройки → Уведомления → «Мой график» у каждого сервиса три варианта: «Всегда», «Рабочий» или «Личный». Рабочие молчат вечером и в выходные, личные — в рабочее время. Сообщения не теряются: они ждут в центре уведомлений.
- Новое: заметки открываются по центру экрана, папки слева. Картинку в заметку можно вставить через Ctrl+V или перетащить.
- Новое: город для погоды на экране блокировки можно выбрать вручную. С включённым VPN город определялся неверно.
- Новое для команд: кнопка «Обновить у всех сотрудников» на сайте. Данные команды обновляются на компьютерах сотрудников за минуту, а не при следующем запуске.
- Изменено: в «Авроре» и «Времени суток» открытая вкладка и половина сплита выглядят как стекло, а не чёрная плашка.
- Исправлено: сотрудник, которого вернули в команду, больше не остаётся на бесплатном плане до перезапуска.
- Исправлено: при входе в команду по ссылке-приглашению почта подтверждается сама.
- Исправлено: в сплите между панелями ровный отступ, рамка фокуса точно по углам.

## [3.7.4]

- Исправлено: вкладки больше не остаются чёрными после долгой работы в фоне. В сплите уснувшая вкладка сама просыпается, когда показывается во второй половине или в сетке. Раньше, например, утром половина сплита была чёрной и не открывала меню по правой кнопке.
- Исправлено: если страница вкладки «упала» (сон компьютера, сбой видеодрайвера, нехватка памяти), вкладка поднимается сама. Кнопка «Обновить» оживляет и вторую половину сплита.
- Исправлено: уведомления Яндекс Телемоста приходят, в том числе когда Centrio свёрнут или в трее.
- Исправлено: вход в WhatsApp на новом устройстве больше не заканчивается сообщением «ошибка базы данных».
- Новое: отдельные окна вкладок выглядят как Centrio и в цветах выбранной темы, в «Авроре» и «Времени суток» — со своим небом за страницей.
- Изменено: в темах «Аврора» и «Время суток» правые панели — светлое стекло с отступами и скруглёнными углами, а у открытого мессенджера больше нет лишней обводки.
- Исправлено: редкий сбой при выключении Windows, когда было открыто окно входа.

## [3.7.3]

- Новое: две темы со своими эффектами. «Аврора» — за окном медленно переливается северное сияние, панели как стекло. «Время суток» — тема сама меняется в течение дня: утро и день светлые, вечер и ночь тёмные, ночью звёзды.
- Новое: в выборе темы у каждой карточки маленькое окно Centrio, где видно, чем тема отличается, и короткая подпись под названием.
- Изменено: свой цвет акцента теперь выбирается на мягком пастельном круге.
- Новое: показ экрана в звонках. В Телемосте, Google Meet, Zoom и других появилось окно выбора: весь экран или отдельное окно, с превью.
- Новое: ссылка на сервис, который у вас уже открыт вкладкой, открывается в этой вкладке, а не в отдельном окне или браузере. Например, Алиса из Яндекс Почты.
- Новое: в мини-плеере у каждого источника своя карточка и своя громкость.
- Новое для команд: задачи можно ставить не только сверху вниз. Сотрудник может отправить руководителю запрос, например «посмотреть договор» или «согласовать действие».
- Изменено: российские сервисы при добавлении по умолчанию работают без VPN. С VPN Яндекс и другие показывают капчу и «запросы похожи на автоматические». Уже добавленные вкладки не меняются, переключить можно в меню вкладки.
- Изменено: «Алиса PRO» в каталоге заменена на «Алису для бизнеса», как это сделал Яндекс. Уже добавленные вкладки «Алиса PRO» остаются.
- Изменено: подсказки и достижения выглядят в стиле приложения. Клик по карточке достижения открывает список достижений.
- Исправлено: уведомления из центра уведомлений (колокольчик) открываются так же, как всплывающие: в нужной вкладке или сплите, а не в новом окне.
- Исправлено: у сотрудников команды вход в сервисы, выданные из кабинета, открывается внутри Centrio, а не в браузере. Раньше, например, Телемост бесконечно грузился после «Войти».
- Исправлено: общий VPN команды из кабинета теперь включается у сотрудников и тогда, когда это ссылка-подписка.

## [3.7.2]

- Новое в ПРО: задачи и календарь теперь одно целое. Нажмите на дату внизу: в месяце отмечены дни с задачами, клик по дню показывает его задачи и сразу даёт добавить новую.
- Новое в ПРО: быстрая задача из любого окна по Ctrl+Alt+Space. Поверх всех программ появляется строка: пишете «Отчёт завтра !1», жмёте Enter — задача уже в списке и в календаре.
- Новое: дату и важность можно писать прямо в тексте задачи: «сегодня», «завтра», «в пт», «12.11», «12 ноября», «через 3 дня», а !1, !2, !3 — важность.
- Новое: в задачах появились вкладки «Сегодня» (вместе с просроченными) и «Предстоящие», где задачи разложены по дням.
- Новое: Ctrl+Shift+L блокирует Centrio PIN-кодом. Сочетание можно поменять в настройках горячих клавиш.
- Новое: клик по уведомлению больше не выбрасывает из сплита. Если сервис уже на экране, фокус просто переходит на него.
- Новое: для каждого сервиса можно выбрать, где открывать его уведомления: в основном окне, в отдельном окне или в нужном сплите. Правая кнопка по сервису → «Уведомления открывать».
- Новое: в сплите вверху видны все сервисы на экране, а тот, где вы сейчас, подсвечен.
- Новое: в сплите время в статистике идёт всем сервисам на экране, а не только одному.
- Изменено: полоса «осталось N дней ПРО» внизу окна убрана. Срок ПРО виден в личном кабинете, а за неделю до конца там появится напоминание.
- Исправлено: задачи больше не пропадают после перезапуска Centrio.
- Исправлено: мини-плеер видит видео в VK Видео, пауза и продолжение работают.
- Исправлено: у руководителя команды больше не появляются мессенджеры сотрудников.
- Исправлено: после перезапуска снова восстанавливается порядок вкладок.

## [3.7.1]

- Новое: сон вкладок. Сервис, которым вы не пользовались полчаса, сам засыпает и не занимает память, а при открытии просыпается. Мессенджеры и почта по умолчанию не засыпают, чтобы не пропускать сообщения. Любую вкладку можно оставить бодрой: правая кнопка → «Не усыплять».
- Новое: точки восстановления. Раз в день Centrio сам сохраняет копию ваших сервисов, папок, сплитов, быстрых ответов и настроек, а кнопка «Сохранить сейчас» делает копию в любой момент. Вернуть всё как было можно в Настройки → Система.
- Новое: рабочее время. Задайте свой график и отметьте рабочие сервисы: вне рабочих часов они не присылают всплывающих окон и не звучат, а сообщения ждут в центре уведомлений.
- Новое: утренняя сводка. Утром ассистент сам напишет, кто писал, пока вас не было, и предложит открыть нужный мессенджер. Только имена и количество, без текста сообщений, и сводка собирается на вашем компьютере.
- Новое: сообщения ассистента видны, даже когда его панель закрыта: рядом с кнопкой появляется карточка, а на кнопке загорается точка.
- Новое: ассистент научился усыплять вкладки, настраивать рабочее время, включать «Не беспокоить», сохранять точки восстановления и отвечать на вопрос «что я пропустил».
- Новое: быстрый переход по Ctrl+K. Ищет сервисы, сохранённые сплиты и действия, понимает русские названия и текст, набранный не в той раскладке.
- Новое: окно настроек переделано в стиле личного кабинета, и в нём появился поиск по настройкам.
- Новое: мессенджеры в отдельных окнах открываются снова после перезапуска, а уведомления от них открывают нужный чат и позволяют ответить прямо из уведомления.
- Новое: чтобы начать работу, нужно создать аккаунт. Это бесплатно, выбранные сервисы сохраняются, а 7 дней ПРО — в подарок.
- Новое для команд: вне рабочего времени, которое руководитель задаёт на сайте, рабочие мессенджеры сотрудника не присылают уведомлений и не звучат. Сообщения не теряются.
- Исправлено: в строке состояния тариф ПРО на год снова называется по-человечески.

## [3.7.0]

- Новое: обновление выглядит по-новому. Пока версия скачивается, под заголовком бежит тонкая полоса цвета вашей темы, а когда всё готово, сверху выезжает строка «Перезапустить» — она ничего не закрывает.
- Новое: если установка обновления не прошла, приложение предложит повторить или скачать установщик с сайта.
- Новое для команд: строгий режим. Руководитель включает его сотруднику, и в Centrio остаются только рабочие мессенджеры: свои не добавить, рабочие не переименовать и не заглушить, ссылки на чужие сайты открываются в браузере.
- Новое для команд: изменения руководителя доходят до сотрудника за секунды, а не через пару минут.
- Новое для команд: на сайте появилась вкладка «Сейчас» — кто на месте, где ждут клиенты, у кого непрочитанные — и вкладка «Отчёты» за 7 и 30 дней.
- Новое для команд: руководитель может выключить или перезагрузить мессенджер сотрудника, попросить войти заново и написать сообщение — оно появится карточкой в Centrio.
- Новое для команд: при удалении сотрудника из команды или выходе из аккаунта рабочие входы на его компьютере стираются.
- Новое для команд: сотрудник всегда видит, что видит руководитель: время, статус и количество непрочитанных. Переписки и экран не видны никому.

## [3.6.1]

- Новое: вход через Telegram. Нажмите кнопку, отсканируйте код или откройте Telegram и подтвердите вход в боте.
- Новое: в личном кабинете появились ссылки на наш канал и бота в Telegram.
- Новое: первый запуск стал проще: сначала выбираете сервисы, а аккаунт можно создать потом.
- Новое: «Первые шаги» помогают освоиться, за их прохождение 3 дня ПРО в подарок.
- Новое: достижения в личном кабинете. Они сохраняются на сервере, а то, что вы уже делали в Centrio, засчитано сразу.
- Новое: подсказки появляются один раз и в нужный момент: например, как разложить сервисы по папкам.
- Исправлено: уведомления больше не остаются без звука: если выбранный свой звук недоступен, играет стандартный.
- Исправлено: свой звук уведомления копируется в папку программы и не пропадает, если исходный файл переместить или удалить.
- Исправлено: настройка «Запускать с системой» снова включается и выключается.

## [3.6.0]

- Новое: вход и регистрация в приложении переделаны в стиле личного кабинета: вход, создание аккаунта и код из письма теперь отдельные экраны.
- Новое: личный кабинет в приложении полностью переделан: разделы Обзор, Активность, Подписка, Устройства и Поддержка, цвета берутся из темы.
- Новое: устройства можно посмотреть и отключить прямо в личном кабинете.
- Новое: история оплат и включение или отключение автопродления прямо в приложении, без перехода на сайт.
- Новое: поддержка теперь внутри личного кабинета: обращения и диалог в одном окне. Отдельная кнопка на боковой панели убрана, новый ответ отмечается точкой на аватаре.
- Новое: клик по уведомлению об ответе поддержки открывает нужный диалог.
- Новое: выход из аккаунта спрашивает подтверждение.
- Новое: настройки применяются сразу, кнопка «Применить» больше не нужна.
- Новое: Esc закрывает любое окно.
- Изменено: единый шрифт Geist во всей программе.
- Изменено: акцентный цвет темы теперь применяется везде, где раньше оставался фиолетовый.
- Изменено: тарифы называются одинаково во всей программе: Базовый и ПРО.
- Изменено: заголовки разделов в настройках больше не повторяют пункты под ними.
- Исправлено: перевод интерфейса на английский, немецкий, испанский, французский, итальянский и китайский дополнен, недостающие строки больше не показываются служебными именами.
- Исправлено: загруженное с компьютера фото профиля снова показывается.
- Исправлено: отметка о новом ответе поддержки больше не пропадает сама.
- Исправлено: обновление ставится без окна установщика, и Centrio сам запускается снова.

## [3.5.5]

- Новое: при выходе из аккаунта Centrio открывается как новое приложение: мессенджеры, папки и настройки сохраняются в вашем профиле и возвращаются после входа в этот же аккаунт. Заново входить в мессенджеры не нужно, а другой человек на этом компьютере ваших данных не увидит.
- Новое: при наведении на скачанный файл в «Загрузках» появляются кнопки «Открыть файл» и «Показать в папке».
- Исправлено: в окне аккаунта над активностью снова видна статистика и нет непереведённых строк.
- Исправлено: в «Истории изменений» кнопка проверки обновлений больше не уезжает за край окна.
- Исправлено: на экране добавления первого мессенджера больше нет лишних полос прокрутки.

## [3.5.4]

- Новое: регистрация по почте теперь подтверждается 6-значным кодом из письма. Аккаунт создаётся только после ввода кода, а «Создать аккаунт» открывает отдельный экран с почтой, Google и Яндексом.
- Новое: 7 дней Pro включаются сразу при создании аккаунта, по почте, через Google и через Яндекс.
- Исправлено: если аккаунт создан через Google или Яндекс, при вводе пароля Centrio подскажет, как войти. На первом экране появилась ссылка «Забыли пароль?».
- Исправлено: вкладка ChatGPT открывает новый адрес chatgpt.com.
- Исправлено: у человека, которого убрали из команды, больше не появляется ошибка синхронизации.
- Новое: кнопка «Проверить обновления» теперь есть и в окне «История изменений» (клик по номеру версии внизу): рядом с ней показывается, нашлась ли новая версия.
- Изменено: на новой установке верхние вкладки (полоса с открытыми мессенджерами над окном) по умолчанию выключены. Включить их можно в настройках. У тех, кто уже пользуется Centrio, ничего не меняется.

## [3.5.3]

- Исправлено: после сбоя на серверах при входе в аккаунт Centrio сверяет копию данных в облаке с данными на вашем компьютере. Если облачная копия старая, она больше не заменяет ваши мессенджеры, папки и настройки: на сервер уходят данные с компьютера.
- Новое: при первом запуске показывается сообщение о восстановлении работы серверов. В нём сказано, что часть данных могла потеряться и что обращения в поддержку из приложения или из личного кабинета рассматриваются в течение часа.

## [3.5.2]

- Новое: подготовка к мобильному приложению. Задачи и быстрые ответы теперь хранятся и в вашем аккаунте (на тарифах Pro и Team): их можно открыть на другом устройстве, а правки подтягиваются в течение минуты. Кроме того, в аккаунт передаётся сводка непрочитанных: только названия мессенджеров и числа. Тексты сообщений никуда не передаются, пока вы сами этого не включите.
- Изменено: срок подписки в строке снизу теперь зелёный, а когда осталось 10 дней и меньше — красный.

## [3.5.1]

- Новое: «Не беспокоить». Кнопка-динамик в шапке теперь выключает звуки и уведомления всех мессенджеров сразу: на 1, 2, 3 или 4 часа либо пока вы не выключите. Страницы мессенджеров при этом тоже замолкают (звук звонков в них тоже). Режим включается и выключается горячей клавишей Ctrl+Alt+D, её можно поменять в настройках. Отключение одной вкладки осталось в том же меню.
- Исправлено: двойной звук на одно сообщение. Если оно приходит сразу двумя путями, Centrio играет сигнал один раз. В MAX собственный звук нового сообщения больше не звучит вторым, пока включён звук Centrio (звуки звонков не тронуты).
- Исправлено: заряд батареи ноутбука не показывался на компьютерах, где ограничен PowerShell. Теперь он виден и там.
- Исправлено: у создателя и участников команды в строке снизу показывался личный срок подписки («24 дня»), а не срок команды. Теперь показывается более долгий срок, а у команды стоит метка TEAM.

## [3.5.0]

- Новое меню правой кнопки в мессенджерах. Оно подстраивается под то, на чём вы кликнули. На ссылке: открыть в новом окне Centrio, в браузере, копировать адрес. На картинке: копировать, сохранить, скопировать адрес. На выделенном тексте: копировать, найти в Яндексе (в Google для других языков), перевести. В поле ввода: вырезать, копировать, вставить, вставить как текст, выделить всё, подсказки орфографии. На пустом месте страницы: «Назад», «Вперёд», «Обновить». Везде есть поиск по странице, масштаб, сохранение и печать страницы, копирование адреса страницы. Если у сайта своё меню (Telegram, Яндекс Диск), остаётся оно, а наше появляется по двойному правому клику или Ctrl+правый клик.
- Новое: «Файлы — в отдельных окнах». Включите переключатель в меню правой кнопки по сервису, и каждый файл, который открывает облако (Яндекс Диск, Облако Mail.ru и похожие), появится в отдельном окне Centrio, а сам список останется на месте. Можно держать рядом несколько документов и фото, повторный клик по тому же файлу показывает уже открытое окно. Вход не повторяется, сессия общая.
- Новые рингтоны: 10 новых звуков, среди них оригинальный «Тук-тук» Telegram (№11) и возвращённый Single. По умолчанию играет №10. Эмодзи в списках убраны, вместо них номера.
- Исправлено: «Загрузить свой звук» не работало и всегда отвечало «Не удалось получить путь к файлу». Теперь свой файл сохраняется, играет сразу и переживает перезапуск.
- Исправлено: двойной звук на одно сообщение. Пока включён звук Centrio, собственный сигнал страницы (например «тук-тук» Telegram) больше не играет второй раз.
- Исправлено: одно и то же сообщение иногда приходило уведомлением дважды. Копии теперь склеиваются.

## [3.3.1]

- Звуки уведомлений теперь играют надёжно: кнопка предпрослушивания и сами сигналы воспроизводятся прямо в Centrio, без запуска дополнительных программ. Это исправляет случаи, когда при нажатии на «играть» не было слышно ничего
- Сайты с защитой от ботов реже отказывают: Centrio теперь представляется настоящим Chrome нужной версии. Например, flowwow.com вместо глухого «Forbidden» показывает обычную капчу, после которой сайт открывается

## [3.3.0]

- Новое: мессенджер в отдельном окне. Нажмите правой кнопкой по мессенджеру в боковой панели и выберите «Открыть в отдельном окне»: он переедет в собственное окно, а в Centrio на его месте останется заглушка с кнопками «Показать окно» и «Вернуть сюда». Закрыли окно, и мессенджер вернулся на своё место
- Отдельное окно открывается широким и аккуратным: своя шапка с иконкой, названием и счётчиком непрочитанного, поиск по странице (Ctrl+F), обновление, закрепление поверх всех окон и ползунок прозрачности. Размер и положение запоминаются. Уведомления и вход продолжают работать, число непрочитанного видно и на панели задач, а при блокировке PIN-кодом окна прячутся
- Новая раскладка сплита «2 больших + 2 малых»: две широкие колонки и третья, разделённая пополам. Удобно держать два главных мессенджера в больших окнах, а задачи и ИИ-помощника в малых справа. Границы двигаются мышью, двойной щелчок возвращает их на место, а сохранённый пресет помнит их положение
- Звук уведомления для каждого мессенджера (Pro) снова в меню правой кнопки: выберите свой сигнал для каждой вкладки и узнавайте, где появилось сообщение, не глядя на экран

## [3.2.2]

- Границы сплита теперь двигаются во всех раскладках: в трёх колонках (две границы) и в сетке 2×2 (вертикальная и горизонтальная). Раньше это работало только в двойном сплите
- Двойной щелчок по границе возвращает её на место: на середину, а в трёх колонках на равные трети
- Положение границ запоминается: у сохранённого сплита своё, у обычного последнее выбранное

## [3.2.1]

- У каждого сохранённого сплита теперь свои положение разделителя и масштаб: настройка одного сплита не меняет остальные и сохраняется после перезапуска
- Масштаб в сплите (Ctrl+ и Ctrl−) меняется и запоминается для той панели, в которой вы работаете
- У сотрудника команды экран «Добавьте свой первый мессенджер» больше не остаётся поверх мессенджеров, которые назначил руководитель. Если руководитель ещё ничего не назначил, экран честно об этом сообщает и предлагает обновить

## [3.2.0]

- Сохранённый сплит теперь закреплён: мессенджеры в нём не меняются. Клик по мессенджеру из этого сплита просто переводит фокус на его панель, а клик по любому другому закрывает сплит и открывает этот мессенджер на всё окно
- Пресеты сплитов можно закрепить в верхней панели: рядом с пресетом в меню появилась кнопка «закрепить», и пресет появляется возле кнопки сплита плиткой с номером. Название видно во всплывающей подсказке, повторный клик закрывает открытый пресет. В меню у каждого пресета виден номер, он совпадает с горячей клавишей Ctrl+Shift+цифра
- Поиск по странице (Ctrl+F) в сплите работает в той панели, где вы находитесь, а не всегда в левой. В строке поиска видно, где именно идёт поиск, и его можно переключить на другую панель
- Время в мессенджерах считается честно: только пока окно Centrio в фокусе и только для того мессенджера, в котором вы работаете. Свёрнутое окно и простой больше не засчитываются

## [3.1.16]

- В окне аккаунта появился блок подписки команды: название команды, ваша роль, места, дата окончания и понятное состояние (активна, скоро закончится, закончилась). Владелец может сразу перейти к продлению. Пока подписка команды закончилась, Pro-места сотрудников отключены, и теперь это видно прямо в приложении

## [3.1.15]

- Исправлены лишние уведомления вида «Новых сообщений: N», которые могли приходить массово: теперь уведомления появляются только о настоящих входящих сообщениях, каждое отдельно. Накопившиеся повторы в центре уведомлений очищаются автоматически

## [3.1.14]

- Повышена производительность: в простое Centrio теперь заметно меньше нагружает видеокарту и процессор, а кулеры ноутбука больше не раскручиваются без причины. Нагрузка на видеопроцесс в простое снизилась в десятки раз

## [3.1.13]

- Исправлено: в свёрнутой боковой панели при выборе сервиса в карточке папки вкладка открывалась, а карточка оставалась на экране. Теперь карточка закрывается сразу после выбора

## [3.1.12]

- Исправлено: ответ из уведомления теперь работает и тогда, когда вкладка мессенджера не выбрана. Раньше Telegram в скрытой вкладке не рисовал чат, и поля ввода не было, из-за чего ответ мог не пройти. Теперь на время ответа страница получает невидимую раскладку (её не видно и она не реагирует на мышь)
- Ответ по-прежнему идёт только в открытый чат и отправляется один раз

## [3.1.11]

- Исправлено: в Telegram ответ из уведомления иногда не находил чат или не отправлялся. Причина: в чате два поля ввода, настоящее и зеркальное, и Centrio печатал во второе. Теперь он печатает в настоящее, и ответ уходит один раз
- Исправлено: в MAX ответ из уведомления вставлял текст дважды и не отправлял. Редактор MAX применяет ввод с небольшой задержкой, и Centrio принимал это за «ничего не вставилось». Теперь он ждёт, пока редактор отреагирует, и вставляет текст один раз
- Исправлено: если ответ не ушёл, Centrio теперь надёжно очищает поле ввода (в MAX обычная очистка не срабатывала) и не оставляет в нём лишний текст
- Ответ по-прежнему идёт только в открытый чат и отправляется один раз

## [3.1.10]

- Переделано: ответ из уведомления теперь ведёт себя как ваш собственный клик по уведомлению. Центрио открывает чат, ждёт, пока страница успокоится, и отправляет в открытый чат. Он больше не отказывается отвечать из-за непонятного названия чата или группы
- Отказ остался только для случая, когда страница точно показывает другой чат, чем в уведомлении (по номеру чата в Telegram)
- Сообщение отправляется один раз и только в поле открытого чата, черновики в других чатах не затрагиваются
- Если ответ всё же не ушёл, его текст копируется в буфер обмена, чтобы его не пришлось набирать заново

## [3.1.9]

- Исправлено: ответ из уведомления в Telegram мог уйти сразу в два чата, в нужный и в тот, что был открыт. Причина: Telegram держит в странице несколько чатов друг под другом, и Centrio мог взять поле ввода не того чата. Теперь работа идёт только внутри открытого чата
- Новое: чат определяется точно по его номеру из уведомления Telegram, а не по названию. Два чата с одинаковым названием больше не путаются
- Сообщение отправляется один раз: второй способ отправки не используется, пока первый мог ещё не успеть сработать, а ваши черновики в других чатах не затрагиваются
- Если чат подтвердить не удалось, ничего не отправляется, а окошко подскажет, что делать

## [3.1.8]

- Исправлено: ответ из уведомления в Telegram снова находит нужный чат, в том числе в группах и темах форумов (в 3.1.7 он ошибочно отказывался отвечать). Центрио сверяет название чата, а не имя отправителя, и не путает похожие названия
- Ответ по-прежнему никогда не уходит в другой чат: если чат подтвердить не удалось, ничего не отправляется, а окошко подскажет, что делать
- Улучшено: проверка работает и когда мессенджер хранит в странице скрытые экраны ранее открытых чатов
- Добавлена диагностика отказа в журнал (без имён и текстов сообщений), чтобы быстрее находить причину, если ответ не отправился

## [3.1.7]

- Исправлено: ответ из уведомления мог уйти не в тот чат, особенно когда сайт мессенджера медленно переключает чат. Теперь Centrio сначала убеждается, что открыт именно чат отправителя (по его имени из уведомления), и только потом печатает. Проверка повторяется перед самой отправкой
- Если нужный чат подтвердить не удалось, ничего не отправляется: появится окошко «Ответ не отправлен». Нажмите на него, чтобы открыть чат и ответить там
- Исправлено: два ответа из уведомлений подряд больше не мешают друг другу и уходят каждый в свой чат
- Исправлено: ваш незаконченный текст в чате после ответа из уведомления возвращается в тот же чат, а не в соседний

## [3.1.6]

- Исправлено: ответ из уведомления мог уйти не в тот чат. Сообщение печаталось, пока сайт мессенджера ещё переключал чат, особенно когда чатов много. Теперь Centrio ждёт, пока откроется нужный чат, и перед отправкой проверяет его: если что-то не так, ничего не отправляется, а вы видите причину. Дубли при медленном ответе сайта тоже исключены
- Исправлено: после ответа из уведомления вас больше не оставляет в чужом чате. В Telegram Centrio возвращает тот чат, в котором вы были, чтобы вы продолжили работу там, где остановились
- Улучшено: окошко уведомления исчезает сразу, как только вы нажали Enter. Если сообщение не ушло, появится отдельное окошко с причиной
- Новое: режим фокуса в сплите. Настройки → Внешний вид → «Режим фокуса в сплите»: пока включён сплит-экран, можно прятать левую панель, правую панель, нижнюю строку и верхнюю строку (она выезжает, если подвести мышь к верхнему краю). При выходе из сплита всё возвращается. По умолчанию режим выключен
- Новое: горячие клавиши сплит-экранов можно менять. Настройки → Горячие клавиши: для каждого сохранённого сплита своя строка. На Windows Ctrl+Shift+цифра иногда занято переключением раскладки клавиатуры, теперь можно выбрать другое сочетание
- Исправлено: когда вы записываете новое сочетание клавиш, занятое сочетание больше не срабатывает как команда, а показывает сообщение, что оно занято
- Улучшено: окна «VPN» и «Загрузки» оформлены так же, как остальные панели

## [3.1.5]

- Новое: все окна справа теперь в одном стиле: ассистент, уведомления, задачи, заметки, пароли, быстрые ответы и плеер. Единая шапка с иконкой, аккуратный поиск и карточки в списках. Все прежние возможности на месте, в том числе поиск по уведомлениям
- Новое: окно ассистента стало понятнее. В шапке логотип Centrio, на пустом экране карточки с готовыми запросами (открыть чат, настроить, задачи и заметки, непрочитанные) и подсказки, чем он может помочь
- Новое: поддержка переделана в стиле ассистента. Перед обращением выбирается тема: поддержка, предложить функцию, найден баг или вопрос по функциям. К сообщению можно прикрепить до 4 картинок (скрепка, вставка из буфера или перетаскивание, только изображения до 5 МБ). В диалоге они показываются превью и увеличиваются по клику
- Новое: бот поддержки обучен работе приложения и умеет читать присланные скриншоты. Он отвечает сразу, а если не может помочь, передаёт обращение команде. Каждое обращение сразу видно команде, и ни одно не остаётся без ответа. В окне поддержки видно, на каком этапе обращение: принято, ответил ассистент, у команды, решено
- Новое: код восстановления для менеджера паролей. При создании хранилища Centrio показывает код: если забудете мастер-пароль, с этим кодом можно задать новый и вернуть доступ к паролям. У уже созданного хранилища код создаётся в настройках менеджера паролей. Код нигде не хранится, поэтому прочитать пароли без мастер-пароля или кода по-прежнему не может никто

## [3.1.0]

- Новое: уведомления переработаны полностью. На каждое сообщение приходит одно аккуратное окошко с именем отправителя, текстом и аватаркой, а не два-три разных, как раньше. Раньше сайт мессенджера и приложение показывали каждое своё, и вид зависел от того, какое успело первым
- Новое: ответ прямо из уведомления, как в Telegram Desktop. В окошке есть поле «Ответить…»: напишите и нажмите Enter, сообщение уйдёт в нужный чат, даже если Centrio свёрнут. Работает в Telegram, WhatsApp и MAX. Слово «Отправлено» появляется только когда сообщение действительно ушло, а если в чате нельзя писать (например, в канале), окошко честно об этом скажет
- Новое: клик по уведомлению открывает именно тот чат, из которого пришло сообщение, и выводит Centrio поверх всех окон, даже если он был свёрнут, закрыт другой программой или спрятан в трей
- Новое: окошко уведомления стало крупнее и аккуратнее: тёмное, спокойное, без лишних цветов. Само закрывается через несколько секунд, пока вы не навели мышь или не начали печатать ответ. В Настройках → Уведомления есть переключатель «Всплывающие окна Centrio»: выключите, чтобы вернуть обычные уведомления Windows
- Исправлено: уведомления приходили не все, особенно из Telegram. Если вкладка мессенджера была открыта, а Centrio свёрнут или перекрыт другим окном, уведомление не показывалось. Теперь приходит всё, что присылает сам мессенджер. Если два человека пишут почти одновременно, показываются оба
- Новое: горячие клавиши работают на любой раскладке, в том числе на русской, и когда курсор стоит внутри мессенджера. Ctrl+1…9 переключает мессенджеры в том порядке, в каком они видны в боковой панели
- Новое: Ctrl+Shift+1…9 открывает сохранённый сплит-экран по номеру, а повторное нажатие закрывает его
- Новое: в нижней строке Centrio показывает заряд батареи на ноутбуках; синхронизация и состояние активности объединены в один спокойный значок

## [3.0.5]

- Новое: на ноутбуках в нижней строке рядом с датой показывается заряд батареи (значок, процент, молния при зарядке, красный при низком заряде). На стационарном компьютере ничего не появляется
- Новое: нижняя строка стала спокойнее. Синхронизация и состояние активности объединены в один значок с короткой подписью справа, а подписка показана аккуратной подписью «PRO · осталось N дн.» с тонкой линией остатка
- Исправлено: Ctrl+1…9 и переход к следующему/предыдущему мессенджеру теперь идут в том порядке, в котором сервисы видны в боковой панели, а не в порядке добавления
- Исправлено: в новом виде папок снова работает перетаскивание: можно менять сервисы местами внутри папки, переносить их в папку и вытаскивать из неё
- Исправлено: PIN-код всегда вводится с клавиатуры при установке и на экране блокировки, даже если до этого курсор стоял внутри мессенджера

## [3.0.4]

- Исправлено: вход через Google в сервисах вроде Todoist больше не заканчивается ошибкой «Что-то пошло не так». Пока идёт вход, вкладка показывает «Выполняется вход…», а затем сразу открывается ваш аккаунт
- Исправлено: вкладка не перезагружается на середине входа, если вы вводите пароль дольше минуты
- Исправлено: VPN-подписки в формате Happ (например, от ResetVPN) теперь читаются: Centrio передаёт идентификатор устройства и понимает конфигурации Xray, а если сервер подписки отказал, объясняет причину вместо несуществующего сервера
- Новое: F11 — приложение на весь экран
- Новое: сочетание для диспетчера вкладок стало короче — Ctrl+J (вместо Ctrl+Shift+M)
- Новое: в Настройках → «Горячие клавиши» сочетания можно менять и сбрасывать. Они работают и когда курсор внутри мессенджера

## [3.0.3]

- Новое: экран «Добавьте свой первый мессенджер». Выберите сервис одной плиткой или вставьте ссылку на любой другой, и всё. Экран больше не закрывает боковую панель и окно
- Исправлено: сотрудники команды больше не застревают на пустом приветствии. Мессенджеры и папки от руководителя появляются сразу после входа, а мастер первого запуска закрывается сам
- Исправлено: при сбое сети или временной недоступности сервера Centrio больше не выходит из аккаунта. Вход сохраняется, а обновление сессии повторяется само
- Улучшено: кнопка «Синхронизировать» убрана из личного кабинета — синхронизация теперь отдельно, в строке состояния

## [3.0.2]

- Приносим извинения за частые обновления: так мы делаем Centrio лучше с каждым днём, и это часть разработки. Спасибо за понимание!
- Новое: синхронизация стала прозрачной. В строке состояния появился значок «Синхронизация»: он показывает, что сейчас с мессенджерами и папками команды, настройками и облаком, а если что-то не получилось, объясняет причину понятными словами. Кнопка «Синхронизировать сейчас» обновляет всё в один клик
- Улучшено: если синхронизация не удалась, Centrio передаёт нам короткий код ошибки (без содержимого), чтобы мы быстрее находили и исправляли причину
- Улучшено: анонимная статистика первого запуска помогает нам понять, где людям трудно начать работу, и сделать это проще. Содержимое переписок и паролей в ней не участвует

## [3.0.1]

- Приносим извинения за частые обновления: так мы делаем Centrio лучше с каждым днём, и это часть разработки. Спасибо за понимание!
- Новое: импорт паролей. Перенесите пароли из Chrome, Edge, Яндекс Браузера, Firefox, Opera, Brave, Bitwarden, 1Password, LastPass, KeePass или любого файла CSV. Внутри пошаговая инструкция для каждого источника, перед импортом видно, сколько паролей найдено, а файл с паролями можно сразу удалить
- Новое: диспетчер вкладок. Показывает, сколько памяти и процессора занимает каждая вкладка, позволяет перезагрузить её или «усыпить», чтобы освободить память, а общий расход виден в строке состояния. Открывается по Ctrl+Shift+M
- Исправлено: у сотрудников команды папки, которые создал руководитель, больше не задваиваются после синхронизации
- Исправлено: уведомления больше не приходят по несколько раз
- Исправлено: пароли синхронизируются между устройствами для Pro. Раньше синхронизация не успевала сохранить хранилище
- Улучшено: безопасность менеджера паролей. Пароль подставляется только на тот же сайт и только по защищённому соединению, защита от подбора мастер-пароля, очистка буфера обмена и блокировка при выходе компьютера в сон
- Исправлено: экран блокировки читается на светлой теме

## [3.0.0]

- Centrio 3.0 — большое обновление. Спасибо, что вы с нами!
- Новое: менеджер паролей. Иконка «Пароли» в правом меню. Пароли хранятся под мастер-паролем и шифруются. Centrio предлагает сохранить пароль после входа на сайт, подставляет его в форму входа одним нажатием, ищет по названию и сайту, умеет генерировать пароли. Один сайт с разными адресами (например letyshops.com и letyshops.com/us) считается одним. Включается и выключается в «Настройки → Панель»
- Новое (Pro): пароли на всех ваших устройствах. Синхронизация идёт только в зашифрованном виде: прочитать пароли без мастер-пароля нельзя
- Новое: экран блокировки. Крупные часы, приветствие по имени, погода, «Пока вас не было» со счётчиками по мессенджерам (без текста сообщений; можно скрыть в «Настройки → Безопасность»). После трёх неверных PIN подряд включается пауза, чтобы PIN нельзя было подобрать
- Новое: экран загрузки. Показывает, что именно загружается, и короткие факты о возможностях Centrio. Язык интерфейса при первом запуске берётся из языка системы
- Новое: у папок новый вид. На значке видны иконки сервисов и счётчик непрочитанных, у папки можно выбрать цвет и заглушить её целиком. Старый вид остаётся: «Настройки → Внешний вид → Папки»
- Новое: фирменный стиль. Логотип и шрифты, как на сайте centrio.me
- Улучшено: запуск стал быстрее. При большом числе мессенджеров с расширениями приложение теперь открывается за несколько секунд вместо десятков секунд
- Улучшено: при добавлении мессенджера выбор «Без VPN» сохраняется сразу, значок VPN на иконке показывается правильно
- Улучшено: кнопка «Войти» на экране входа занимает всю ширину

## [2.9.16]

- Приносим извинения за частые обновления: так мы делаем Centrio лучше с каждым днём, и это часть разработки. Спасибо за понимание!
- Новое (Centrio TEAM): командное хранилище доступов. Руководитель сохраняет логин и пароль от сервиса на странице команды, а у сотрудника над мессенджером появляется кнопка «Войти автоматически». Пароль шифруется на устройстве и сотруднику не показывается
- Новое (Centrio TEAM): видно, вошли ли сотрудники в назначенные мессенджеры. Статус «Вход выполнен» или «Нужен вход» на странице команды, напоминания сотруднику и руководителю
- Новое (Centrio TEAM): при назначении мессенджера руководитель выбирает, работает ли он через VPN или напрямую
- Новое: папки можно перетаскивать в рабочие пространства, список пространств раскрывается сам
- Новое: всплывающие уведомления Windows для ВКонтакте при новых сообщениях
- Улучшено: у папок по умолчанию фирменный цвет, а «Сбросить все настройки» теперь выходит и из всех мессенджеров
- Улучшено: подключение VPN по подписке стало надёжнее, при ошибках приложение подсказывает, что делать
- Улучшено: при регистрации появилось отдельное согласие на обработку персональных данных

## [2.9.15]

- Приносим извинения за частые обновления: так мы делаем Centrio лучше с каждым днём, и это часть разработки. Спасибо за понимание!
- Новое: папки стали нагляднее. На значке видны иконки сервисов и счётчик непрочитанных, у папки можно выбрать цвет и заглушить её целиком. В широком сайдбаре папка раскрывается списком, в узком открывается всплывающее окно с названиями и подписями сервисов. Старый вид остаётся: «Настройки → Внешний вид → Вид папок»
- Новое: окно оформления Pro стало понятнее. Выгоды по группам, сравнение Free / Pro / Team, цена за месяц или за год прямо в окне
- Новое (Centrio TEAM): владелец создаёт для сотрудника пространства и папки и раскладывает по ним его мессенджеры. У сотрудника они появляются сами с пометкой «от руководителя», свои папки остаются
- Улучшено: раздел настроек «Рабочее пространство» теперь называется «Панель». Меню переключения пространств стало аккуратнее

## [2.9.14]

- Приносим извинения за частые обновления: так мы делаем Centrio лучше с каждым днём, и это часть разработки. Спасибо за понимание!
- Улучшено (Centrio TEAM): раскладка мессенджеров сотрудников по папкам и разделители боковой панели теперь передаются между всеми вашими компьютерами
- Улучшено: настройки аккаунта больше не затираются при входе со старой версии приложения

## [2.9.13]

- Новое (Centrio TEAM): у задач есть комментарии — сотрудник и руководитель обсуждают задачу, а сотрудник может отметить её выполненной и приложить результат; новый комментарий приходит со звуком и красным кружком
- Новое: окно «Добавить сервис» стало удобнее и красивее — категории слева, короткие подписи у каждого сервиса, карточка справа, где до добавления можно задать название вкладки, папку и VPN; вставьте ссылку на любой сайт, и Centrio подтянет его иконку; кнопка «Добавить и выбрать ещё» и список недавно добавленных
- Новое (PRO): «Настройки → Рабочее пространство» — скрывайте ненужные иконки правой панели (AI-ассистент, задачи, заметки, быстрые ответы, медиаплеер) и меняйте их порядок; остальные иконки поднимаются вверх, настройка синхронизируется между устройствами
- Улучшено (Centrio TEAM): после входа в аккаунт назначенные мессенджеры и настройки команды появляются сразу
- Улучшено (Centrio TEAM): мессенджеры сотрудников, разложенные по папкам, остаются в своих папках после перезапуска Centrio
- Улучшено: из контекстного меню мессенджера убран пункт «Инструменты разработчика» — консоль открывается по F12

## [2.9.12]

- Новое (Centrio TEAM): задачи сотрудникам — владелец или администратор ставит задачу в приложении или на centrio.me/team, у сотрудника она появляется в разделе «Задачи» → «От руководителя» с красным кружком и звуком
- Улучшено (Centrio TEAM): мессенджеры сотрудников, которые вы раскладываете по папкам, остаются в своих папках после перезапуска Centrio
- Улучшено: у быстрых ответов всегда видна ручка для перетаскивания, в том числе на светлой теме
- Улучшено: AI-ассистент и поддержка знают о задачах для команды и подскажут, как ими пользоваться

## [2.9.11]

- Новое: быстрые ответы можно менять местами — перетащите ответ мышью или нажмите Alt+↑/↓
- Улучшено: обновления устанавливаются автоматически при следующем запуске Centrio — достаточно просто открыть приложение
- Улучшено: в личном кабинете в разделе «Устройства» видно название компьютера, версию Centrio и время последней активности, а текущее устройство отмечено точно
- Улучшено: папки и их содержимое надёжнее сохраняются — при выходе из аккаунта или смене тарифа они остаются на месте

## [2.9.10]

- Исправлено: AI-ассистент снова работает с заметками — после обновления 2.9.8 он ошибочно отвечал, что заметки выключены
- Улучшено: AI-ассистент знает о быстрых ответах и оповещениях «Клиент ждёт ответа» и подскажет, как ими пользоваться

## [2.9.9]

- Новое (PRO): быстрые ответы — иконка в правой панели. Сохраните тексты, которые часто пишете клиентам (адрес, часы работы, цены), и копируйте их в любой чат одним кликом. Синхронизируются между устройствами
- Новое (Centrio TEAM): владелец задаёт быстрые ответы для всей команды на centrio.me/team — они сразу появляются у сотрудников
- Новое (Centrio TEAM): оповещения «Клиент ждёт ответа» — если сообщение в мессенджере сотрудника долго остаётся непрочитанным, владелец получает уведомление в приложение, на почту или в Telegram. Время ожидания, повторы, рабочие часы и сотрудники настраиваются на centrio.me/team
- Исправлено: после принудительного закрытия программы мессенджеры могли «выпадать» из папок — несохранённые в облаке изменения больше не перезаписываются старой копией
- Исправлено (Centrio TEAM): если сотрудник выключал звук у назначенного мессенджера, владелец не видел в нём непрочитанные сообщения
- Исправлено: светлая тема — тёмные подсказки при наведении на мессенджер, тёмные заголовки в окне добавления мессенджера, белые прямоугольники в полях поиска
- Улучшено: иконка заметок видна всегда — без Pro при нажатии показывается предложение оформить Pro

## [2.9.8]

- Исправлено (Centrio TEAM): тема оформления, принудительно заданная владельцем команды, могла тут же откатываться обратно на личную тему сотрудника — теперь применяется и держится надёжно у всех участников команды
- Исправлено (Centrio TEAM): заметки у некоторых участников команды не открывались (иконка нажималась, панель тут же закрывалась) — причина в проверке доступа, не учитывавшей Pro через оплаченное место в команде
- Новое: заметки (PRO) теперь доступны сразу, без необходимости включать их в Настройки → Расширения
- Новое: обращения в поддержку можно скрыть из своего списка (крестик рядом с обращением) — если поддержка ответит по нему снова, оно появится опять
- Улучшено: главное меню (три палочки) стало компактнее — «Отменить»/«Повторить» убраны, «Вырезать/Копировать/Вставить/Удалить/Выделить всё» собраны в подпункт «Правка»

## [2.9.7]

- Убрано: «Чат для сайта» больше не предлагается при первом запуске и в окне выбора мессенджера — уже подключённые продолжают работать как раньше

## [2.9.6]

- Новое: у поддержки теперь своё отдельное окно вместо вкладки внутри профиля — и оно открывается сразу на созданном обращении, без лишнего клика
- Новое: переписка с поддержкой в реальном времени — новые сообщения появляются сами, без переоткрытия чата, с индикатором «печатает…» (видно, отвечает ли живой человек или бот)
- Новое: полноценные уведомления об ответах поддержки — в центре уведомлений, синий значок на иконке поддержки и звук (если звуки включены)
- Улучшено: бот поддержки больше не оставляет вопрос без ответа — если сразу ответить не может, сначала уточняет детали (что не работает, как воспроизвести), и только потом передаёт живому специалисту вместо тишины
- Улучшено: личный кабинет полностью переработан — более просторная вёрстка, статистика и активность в виде карточек с иконками, график активности за 7 дней теперь плавная кривая с подсказкой значения при наведении

## [2.9.5]

- Новое: у поддержки теперь своя иконка в сайдбаре (рядом с VPN, загрузками и настройками) — с тихим значком, если пришёл новый ответ. Больше не нужно открывать профиль, чтобы её найти
- Новое: простые вопросы в поддержку (цены, что входит в тариф, как оформить возврат и т.п.) теперь может закрыть автоматический ответ — сразу, без ожидания. Всё, что сложнее или касается конкретно вашего аккаунта, по-прежнему передаётся живому человеку

## [2.9.4]

- Исправлено: мини-плеер в правом сайдбаре часто не появлялся, даже когда в одной из вкладок реально играло видео или музыка — при неудачной первой попытке определить вкладку опрос состояния навсегда отключался для этой вкладки вместо повторной попытки при следующей загрузке страницы

## [2.9.3]

- Новое: ссылка «Забыли пароль?» на экране входа в личный кабинет — открывает страницу восстановления пароля на сайте (письмо со ссылкой сброса)
- Исправлено: при регистрации теперь проверяется, что введён настоящий email — раньше можно было ввести что угодно (например номер телефона), из-за чего аккаунт потом не мог получить ни одного письма (подтверждение, сброс пароля)

## [2.9.2]

- Исправлено: автообновление у части пользователей тихо не применялось — приложение скачивало новую версию, перезапускалось, но фактически оставалось на старой. Причина — установка в общую папку `Program Files` требует прав администратора, а неподписанный тихий апдейт не мог их получить в фоне и просто прерывался. Теперь Centrio устанавливается в пользовательскую папку (без прав администратора), и автообновление проходит надёжно. Пользователям, у кого обновление уже застряло, один раз потребуется скачать и установить новую версию вручную с сайта — дальше автообновление снова заработает как обычно

## [2.9.1]

- Исправлено (Centrio TEAM): сайты, назначенные владельцем организации сотруднику, иногда навсегда оставались белым окном и не загружались вовсе. Причина — проверка безопасности в главном процессе разрешала подключение вебвью только для личных мессенджеров пользователя, а назначенные через Тим специально не сохраняются локально (чтобы не расходиться со списком на сервере) — поэтому попадали под блокировку. Теперь для них есть отдельный, корректно работающий список разрешений
- Исправлено (Centrio TEAM): VPN у мессенджеров, назначенных через Тим, каждый раз при перезапуске приложения принудительно включался заново — даже если сотрудник явно выключил его для мессенджера, которому VPN не нужен. Теперь состояние VPN для таких мессенджеров сохраняется и больше не перезаписывается при следующем запуске

## [2.9.0]

- Новое: личный кабинет в приложении — поддержка и обращения прямо в Centrio (PRO). Список обращений, переписка с поддержкой и ответы — всё синхронизировано с личным кабинетом на сайте, включая обращения, созданные раньше через сайт. На кнопке «Поддержка» появляется значок с числом новых ответов, на которые вы ещё не отреагировали
- Новое: продление подписки в один клик. Если карта уже привязана (было оформлено продление с сохранением данных карты), кнопка «Продлить» в личном кабинете сразу списывает оплату и продлевает подписку — без перехода на сайт и повторного ввода карты
- Новое: горячие клавиши для сплит-экрана — `Ctrl+Shift+1…9` мгновенно открывает нужный сохранённый экран сплита по порядку в панели пресетов, добавлено в раздел «Горячие клавиши» настроек
- Новое: ассистенту рассказали про новые возможности приложения — он умеет открывать сохранённые экраны сплита по названию и отвечать на вопросы о статусе подписки (тариф, сколько дней осталось, место в команде Centrio TEAM)
- Улучшено: кнопка синхронизации с облаком в личном кабинете — иконка теперь по-настоящему крутится, пока идёт синхронизация, и на секунду показывает зелёную галочку по завершении, вместо простой смены надписи
- Улучшено: разбивка активности по мессенджерам в личном кабинете стала компактнее — показывает три самых используемых сервиса без громоздкого графика с полосками, который раньше занимал много места
- Исправлено: при запуске приложения мессенджеры и тема оформления иногда подгружались с устаревшими данными (например, тема неожиданно сбрасывалась на стандартную) — увеличен таймаут ожидания облачной синхронизации при старте, и её результат больше не отбрасывается, если пришёл чуть позже положенного
- Исправлено (Centrio TEAM): мессенджеры, назначенные владельцем организации, иногда не появлялись у сотрудника сразу после запуска приложения — добавлены быстрые повторные попытки синхронизации в первые секунды после старта
- Исправлено (Centrio TEAM): мессенджеры, назначенные владельцем организации, больше нельзя удалить со стороны сотрудника; владелец теперь может запретить сотруднику добавлять собственные мессенджеры сверх назначенных
- Исправлено (Centrio TEAM): логотип организации иногда не отображался в приложении даже после успешной загрузки в личном кабинете на сайте
- Исправлено: в сплит-экране (два окна, тройной сплит, 2×2) индикатор активной вкладки в шапке рядом с логотипом иногда показывал не ту вкладку, что реально была в фокусе
- Исправлено: горячие клавиши масштаба вкладки (Ctrl+ / Ctrl−) иногда не срабатывали — зависело от того, стоял ли фокус на самом приложении или внутри открытого мессенджера, и от того, какой клавиатурой (обычной или цифровой) вы пользовались
- Исправлено: экран блокировки — иконка удаления символа PIN-кода была визуально кривой, заменена на ровный крестик; панель с цифрами сделана уже; часы опущены чуть ниже; шрифт кнопок PIN-пада приведён к общему шрифту приложения (раньше рисовался системным шрифтом)
- Переименовано: кнопка «+» в сайдбаре теперь называется «Добавить сервис» вместо «Добавить мессенджер» — так понятнее для сервисов вроде почты, документов и CRM, которые мессенджерами не являются

## [2.8.6]

- Переименовано: кнопка «+» в сайдбаре теперь называется «Добавить сервис» (была «Добавить мессенджер») — так понятнее для сервисов вроде почты, документов и CRM, которые мессенджерами не являются
- Новое (Centrio TEAM): мессенджеры, назначенные владельцем организации, больше нельзя удалить со стороны сотрудника — пункт «Удалить» скрыт в контекстном меню для таких вкладок
- Новое (Centrio TEAM): владелец может запретить сотруднику добавлять собственные мессенджеры — кнопка «+» блокируется, если такое разрешение выключено в панели управления командой
- Исправлено: логотип организации (Centrio TEAM) иногда не показывался в приложении даже после успешной загрузки в личном кабинете — повторная попытка отображения больше не блокируется, если самая первая попытка не удалась
- Исправлено: в сплит-экране (два окна, тройной сплит, 2×2) индикатор активной вкладки в шапке иногда показывал не ту вкладку, что реально была в фокусе
- Исправлено: при запуске приложения мессенджеры и тема оформления иногда подгружались с устаревшими данными (например, тема неожиданно менялась на стандартную) — увеличен таймаут ожидания облачной синхронизации при старте, и её результат больше не отбрасывается, если пришёл чуть позже
- Исправлено (Centrio TEAM): мессенджеры, назначенные владельцем организации, иногда не появлялись сразу после запуска приложения — добавлены быстрые повторные попытки синхронизации в первые секунды после старта

## [2.8.5]

- Новое: раздел «Документы» в окне добавления сервиса — Google Docs, Google Sheets, Google Slides, Яндекс Документы, Word Online, Excel Online, MEGA, Яндекс Диск, Google Drive, официальные фирменные иконки
- Новое: статус подписки в нижней строке состояния теперь показан цветным прогресс-баром вместо простого текста — зелёный в начале периода, плавно переходит в оранжевый к середине и в красный ближе к концу
- Новое: полностью переработана верхняя шапка приложения
  - Старое текстовое меню (Файл / Правка / Вид / Окно / Справка) заменено компактной кнопкой-«гамбургером» (три горизонтальные палочки) слева от кнопок свернуть/развернуть/закрыть окна — то же самое меню целиком, просто в одном выпадающем списке вместо пяти вкладок, логично сгруппированное (Настройки → правка → масштаб → доп. пункты → Выход в самом низу)
  - Рядом с гамбургером — четыре всегда видимые «под рукой» иконки: Назад, Перезагрузить, Вперёд, Выключить звук
  - Сплит-экран переехал сюда же из бокового меню — кнопка та же, просто на новом месте
  - Справа от логотипа — вертикальная полоска, иконка и название открытой сейчас вкладки, обновляется при переключении между мессенджерами
- Улучшено: иконки в шапке приведены к единому размеру и толщине линии, подсветка кнопок убрана — теперь только мягкое посветление при наведении, без плашки фона
- Исправлено: всплывающее окно выбора раскладки сплит-экрана могло полностью уезжать за правый край экрана — пересчитано позиционирование под новое место кнопки
- Исправлено: рамка активной панели сплит-экрана могла перекрывать открытое меню шапки — само меню теперь рендерится поверх всего интерфейса
- Исправлено: подменю «Масштаб приложения» при наведении не помещалось на экране — теперь раскрывается в другую сторону

## [2.8.4]

- Исправлено: выпадающий список рабочих пространств в сайдбаре мог неожиданно сворачиваться — при правом клике по самому пространству (переименование/удаление), при правом клике по мессенджеру в сайдбаре («В пространство»), при обычном клике по мессенджеру или по вкладке в шапке. Список теперь закрывается только вручную (повторным кликом по кнопке-переключателю) или клавишей Esc
- Исправлено: контекстное меню мессенджера при выборе «В пространство»/«В папку» закрывалось сразу же, оставляя меню выбора пространства/папки висящим без видимой связи с исходным меню — теперь первый уровень меню остаётся на месте, пока не выбрать пункт или не кликнуть в другом месте

## [2.8.3]

- Новое: VPN переведён на движок Xray-core (тот же, что использует Happ) для vmess/vless/trojan/shadowsocks, включая XHTTP/Reality/gRPC/WS/HTTPUpgrade транспорты — серверы, которые раньше не подключались вообще (в том числе с XHTTP), теперь работают так же, как в Happ. sing-box оставлен только для hysteria2-ссылок, которые Xray-core не поддерживает
- Улучшено: оба VPN-движка (Xray-core и sing-box) теперь вшиты прямо в установщик — скачивание с GitHub на машине пользователя больше не требуется вообще. Раньше движок докачивался при первом подключении VPN, и именно в тех сетях, где VPN и нужен, GitHub Releases нередко рвал соединение, из-за чего подключение иногда получалось только с нескольких попыток
- Исправлено: подключение/отключение/переключение VPN перезагружало вообще все открытые вкладки мессенджеров — теперь перезагружаются только те, у кого VPN реально включён и прокси действительно изменился
- Новое: в панели VPN — кнопки «Обновить пинг» и «Обновить» (список серверов из подписки), доступны и до подключения

## [2.8.2]

- Исправлено: VPN мог визуально «включаться», но сразу ломать WhatsApp и Telegram без возможности переподключения — воспроизведено с тривиальным локальным SOCKS5-релеем, показавшим, что дело не в VPN-узле: `session.setProxy()` меняет сетевую среду уже загруженной вкладки, и WhatsApp Web (не переживает это на своей стороне, IndexedDB-сессия) остаётся в разбитом состоянии навсегда. Main-процесс теперь шлёт `vpn-proxy-changed` после каждого реального применения прокси, рендерер перезагружает затронутые вкладки
- Исправлено: серверы с транспортом XHTTP не подключались вообще без какой-либо ошибки — sing-box (VPN-движок приложения) никогда не поддерживал этот транспорт ни в одной версии (PR в апстрим был закрыт без слияния), теперь показывается понятное сообщение вместо тихого "ничего не происходит"
- Исправлено: клавиша Esc теперь закрывает любые контекстные меню и попапы — раньше была подключена только к быстрому поиску и поиску по странице
- Исправлено: в тройном и четвёртом (grid) сплит-экране подсветка активного мессенджера в сайдбаре не обновлялась при переключении фокуса между вкладками сплита — работало только в обычном двойном сплите

## [2.8.1]

- Исправлено: шрифт в нижнем ряду сайдбара (Заблокировать, Сплит-экран, VPN, Загрузки, Настройки, аккаунт) не совпадал по весу с названиями мессенджеров — `.activity-btn-label` остался на font-weight 600, когда `.messenger-name` утоньшили до 400 в 2.8.0
- Исправлено: при наведении на кнопки развёрнутого сайдбара текст визуально «увеличивался» — `.activity-btn:hover`'s `transform: scale(1.08)` (нужен для приятного pop-эффекта иконки в свёрнутом доке) масштабировал всю кнопку целиком вместе с видимым текстом в развёрнутом режиме

## [2.8.0]

- Новое: «Рабочие пространства» (Pro, расширение) — сгруппируйте свои папки по пространствам (например, для разных филиалов или проектов) и переключайтесь между ними одним кликом, не теряя из виду ничего лишнего. Включается в Настройки → Расширения, работает вместе с обычными папками — папка может как входить в пространство, так и оставаться вне их (тогда она видна всегда)
- Новое: перемещение отдельных мессенджеров между рабочими пространствами — рядом с кнопкой «В папку» появилась кнопка «В пространство»
- Новое: в уведомлениях добавлена отдельная кнопка «Без звука» — уведомления продолжают приходить, но без звукового сигнала
- Исправлено: мини-плеер мог со временем перестать замечать, что музыка играет, при длительном прослушивании — `contents.executeJavaScript()` мог зависнуть навсегда, если внутренняя навигация страницы (смена трека) совпадала по времени с опросом, из-за чего опрос переставал работать до перезапуска вкладки
- Исправлено: переименование мессенджера или папки обновляло только всплывающую подсказку/вкладку сплит-экрана, но не сам видимый текст в сайдбаре
- Исправлено: у папок не было видимого названия — ни в развёрнутом сайдбаре (только иконка), ни при открытии самой папки (узкая 70px-панель была рассчитана только на иконки, даже когда основной сайдбар был раскрыт)
- Улучшено: обновлён основной шрифт приложения (Golos Text) и добавлена фирменная точка в логотипе — единый стиль с сайтом centrio.me; логотип и точка в шапке скорректированы по размеру после первого прохода (18px вместо изначальных 16px/перегретых 22px, точка — 3.5px)
- Улучшено: переключатель рабочих пространств — иконка кнопки отражает иконку активного пространства, список открывается инлайн под кнопкой (раздвигая соседние иконки дока, а не всплывающим окном), цветной кружок-бейдж убран (роль дублировал сменившуюся иконку), название пространства подсказывается сбоку при наведении на кнопку — тем же способом, что и у мессенджеров/папок, а не системной подсказкой по центру

## [2.7.2]

- Исправлено: заметки — открытие панели заметок сразу после переключения на неё иногда не реагировало на клик по заметке (список каждый раз заново перезагружался с сервера, из-за чего клик мог не попасть по уже готовой карточке)
- Исправлено (по-настоящему): почта всё ещё показывалась в мини-плеере даже после прошлого фикса — нашёлся второй, независимый и ничем не ограниченный механизм определения "играющего" медиа, который считал декоративное фоновое видео тёмной темы Яндекс.Почты «музыкой»; отключён

## [2.7.1]

- Исправлено: заметки могли пропадать и снова появляться / не синхронизироваться — сервер по ошибке применял общий лимит защиты от анонимных запросов (100 запросов/15 минут на IP) к заметкам и другим авторизованным разделам приложения (синхронизация, статистика, задачи, поддержка), из-за чего обычное набирание текста в заметке иногда «съедало» весь лимит
- Исправлено: вход через Grok — на последнем шаге авторизация иногда открывала системный браузер и возвращала на экран входа вместо завершения внутри приложения (собственный экран входа xAI, accounts.x.ai, не распознавался как страница авторизации)
- Исправлено: почта иногда всё ещё «зависала» в мини-плеере — если почтовый сервис был добавлен раньше, чем появилась текущая классификация категорий, устаревшая сохранённая категория могла перебивать актуальную проверку
- Исправлено: вложения из Яндекс.Почты не скачивались (кнопка «Скачать» не реагировала ни из письма, ни из окна просмотра) — такие вложения передаются как blob-ссылка, а не обычная ссылка на файл, и раньше уходили в системный браузер, который не может её открыть

## [2.7.0]

- Новое: «Чат для сайта» (Pro) — подключите виджет чата на свой сайт и получайте сообщения от посетителей прямо в Centrio, отдельной вкладкой мессенджера. Можно настроить цвет и логотип виджета под свой бренд. Функция помечена как «Альфа» — активно дорабатывается, сообщайте о багах
- Новое: команды и организации — владелец аккаунта может выдавать сотрудникам доступ к нужным мессенджерам, видеть статистику активности (без доступа к содержимому переписки), включать общий VPN сразу всем, задавать единое оформление и логотип компании
- Новое: задачи стали мощнее — сроки, приоритет, заметки, подзадачи и напоминания с уведомлением на рабочий стол
- Улучшено: блокировщик рекламы существенно расширен и теперь работает сразу для новых вкладок, без перезапуска приложения
- Исправлено: вход через Google, Яндекс и Grok внутри мессенджеров больше не завершался чёрным экраном или зависанием окна входа
- Исправлено: ссылки-приглашения Telegram и MAX теперь открываются прямо в уже добавленной вкладке мессенджера, а не во внешнем браузере
- Исправлено: в почте Mail.ru переход по внутренним ссылкам (например, «Входящие») больше не уводит во внешний браузер или отдельное окно
- Исправлено: «Чат для сайта» не переключался как обычная вкладка, а часть сообщений с сайта не доходила из-за внутреннего ограничения на частоту запросов — оба бага устранены
- Исправлено: «Чат для сайта» иногда пропадал (чёрный экран) после перезапуска приложения — теперь сохраняется надёжно
- Улучшено: «Чат для сайта» — цветные аватары собеседников, время сообщения внутри самого сообщения, поиск и фильтр по диалогам, быстрые заготовленные ответы, уведомления о новых сообщениях с сайта
- Исправлено: создать вторую папку в боковой панели иногда было невозможно, если в сайдбаре не оставалось свободного места для правого клика — добавлена ещё одна точка входа для создания папки

## [2.6.12]

- Исправлен краш при запуске в тестовой сборке 2.6.11 (в проде не был, только в локальной проверке)
- Участники команды теперь получают Pro-доступ только за реально оплаченные места — с отдельным золотым оформлением, чтобы было видно, что Pro от команды

## [2.6.11]

- Исправлено: некоторые вкладки (например, почта) могли по ошибке попадать в мини-плеер

## [2.6.10]

- ИИ-ассистент теперь ищет по полному тексту всей истории уведомлений, а не только по последним

## [2.6.9]

- Лимит хранения уведомлений увеличен до 10 000 — список при этом остаётся быстрым, поиск работает по всей истории

## [2.6.8]

- Новое: в Настройках → Уведомления можно выбрать, сколько уведомлений хранить
- Мини-плеер теперь реагирует только на вкладки из категории «Медиа» — голосовые сообщения в мессенджерах больше не поднимают его

## [2.6.7]

- Мини-плеер: кнопки «вперёд»/«назад» больше не мигают, всегда на месте
- Исправлены значки, которые могли не показываться (медиаплеер, уведомления, поиск, профиль, экран блокировки, VPN)
- Обновлена светлая тема: логотип в верхнем углу и палитра цветов

## [2.6.6]

- Мини-плеер: только реально запущенные источники, стабильная подсветка при наведении, аварийная иконка на случай устаревшего значка
- Исправлено: контекстное меню задач не закрывалось при клике в другом месте
- Очистка истории ИИ-ассистента — окно подтверждения теперь в стиле приложения

## [2.6.5]

- Мини-плеер: источник теперь остаётся в списке, пока открыта вкладка, с кнопкой «Убрать» и переключением плей/пауза
- Исправлено: контекстное меню заметок иногда не закрывалось
- Новое: поиск-фильтр в панели уведомлений
- Обновлена светлая тема: логотип, раздел «О приложении» и иконки тем в оформлении
- Исправлен внешний вид палитры цветов в настройках
- Исправлено отображение выбранного режима ИИ-ассистента; «Наша нейросеть» переименована в Centrio AI

## [2.6.4]

- Исправлено: VPN не подключался ни к одному серверу

## [2.6.3]

- Исправлено: подключение по ссылке в VPN могло не срабатывать

## [2.6.2]

- Улучшена надёжность VPN — более стабильное подключение и переподключение
- Исправлено: уведомления от мессенджеров могли не показываться
- Обновлено: иконка мини-плеера теперь всегда на месте в сайдбаре и подсказывает, когда ничего не воспроизводится
- Исправлена иконка Заметок
- Обновлена светлая тема — более чистый, современный белый дизайн
- Улучшена синхронизация статуса подписки Pro

## [2.6.0]

- Новое: Заметки — новый плагин (PRO/TEAM) прямо в приложении: обычные заметки и списки покупок с синхронизацией на всех устройствах, поиск, цветные метки, архив, ручная сортировка перетаскиванием, закрепление важного, дублирование и дата последнего изменения
- Новое: ИИ-ассистент научился управлять мини-плеером (пауза, следующий/предыдущий трек) и работать с заметками — создавать, закреплять, удалять, читать список покупок
- Обновлено: настройки приложения полностью переоформлены — новый, более премиальный дизайн
- Новое: в Задачах теперь можно удалять целые категории (списки), а не только отдельные задачи
- Повышена стабильность и безопасность: усилена защита экрана блокировки и хранения ключей/токенов, устранено зависание ИИ-ассистента без ответа, закрыты редкие гонки при подсчёте лимита ассистента и оформлении возврата платежей

## [2.5.3]

- Исправлено: на macOS не работали Cmd+C/Cmd+V и другие системные сочетания клавиш — восстановлено системное меню Edit
- Исправлено: вложения из Яндекс.Почты (и похожих веб-клиентов) не скачивались, открывался только предпросмотр во внешнем браузере
- Исправлено: кнопка мини-плеера не показывалась, когда играла ВК Музыка
- Новое: раздел «Видеозвонки» — Яндекс Телемост, Zoom, Google Meet, Microsoft Teams, Webex
- Новое: в «Продуктивность» добавлены AmoCRM, Мегаплан, RetailCRM
- Обновлена иконка VK Видео

## [2.5.2]

- Новое: добавлена Алиса PRO (alicepro.yandex.ru) в раздел «Нейросети»
- В разделе «Нейросети» убран дублирующий обычный значок SYNTAX — теперь показывается только большая промо-плитка (в «Популярных» обычный значок SYNTAX остался)

## [2.5.1]

- Исправлен мини-плеер — после обновления до 2.5.0 переставал показываться, даже когда музыка или видео играли в открытых мессенджерах
- Восстановлена промо-плитка SYNTAX в разделе «Нейросети»
- Программа стала ещё безопаснее

## [2.5.0]

- Новое: подписка Centrio TEAM — корпоративная версия для команд, покупка мест (seats), приглашение участников по ссылке, раздел «Команда» в личном кабинете
- Новое: мини-плеер справа — показывает, что сейчас играет в открытых мессенджерах (музыка или видео), с кнопками паузы, воспроизведения и переключения трека
- Новое: добавлены мессенджеры и сервисы — Element, Threema, Wire, Zalo, GroupMe, Threads, Snapchat, Google Meet, Webex, Chatwork, SYNTAX
- Новое: добавлен раздел «Медиа» — YouTube, Spotify, Яндекс Музыка, VK Видео, Shazam, Ivi, Кинопоиск и другие
- Исправлена иконка Я.Мессенджера
- Программа стала ещё безопаснее

## [2.4.0]

- Вход через Google, Яндекс и Grok больше не подвешивает приложение и не оставляет чёрный экран после закрытия окна авторизации — переработано всплывающее окно входа: устранена гонка при передаче данных входа обратно во вкладку мессенджера, вкладка теперь переходит на реальную страницу после успешного входа вместо простой перезагрузки
- Новое: ссылки-приглашения MAX (max.ru/join/...) и Telegram (t.me/..., tg://resolve, tg://join) теперь открываются в уже добавленной вкладке нужного мессенджера вместо внешнего браузера — работает и по клику внутри другого мессенджера, и по ссылке, открытой вне приложения; если подходящей вкладки нет, поведение как раньше — открытие во внешнем браузере

## [2.3.0]

- Исправлен баг: вход через Google, Яндекс и другие способы входа внутри мессенджеров мог открыть окно во внешнем браузере и не вернуться обратно в приложение — окно входа теперь всегда закрывается и возвращает в мессенджер после успешного входа
- Мессенджер «Яндекс Чат» переименован в «Я.Мессенджер», адрес обновлён на актуальный (yandex.ru/chat)
- Исправлен баг: копирование и вставка (Ctrl+C/Ctrl+V) могли молча не работать в некоторых мессенджерах — буфер обмена, звонки (микрофон/камера) и системные уведомления от самой страницы теперь разрешены явно
- Исправлен баг: при открытом сплит-экране уведомление о новом сообщении иногда дублировалось, даже если чат уже был виден на экране во второй панели
- Исправлен баг: статистика активности считала время только по основному (первому) мессенджеру в сплит-экране, даже если пользователь работал в другой открытой рядом вкладке — теперь время учитывается за тем окном, которое реально в фокусе

## [2.2.0]

- Новое: справа появился второй сайдбар — Ассистент (скоро), Планировщик задач и уведомления теперь там, а не слева
- Новое: Планировщик задач — можно создавать отдельные списки (категории) задач, закреплять важные, отмечать выполненные
- Новое: первый запуск теперь начинается с входа в аккаунт (Google, Яндекс или почта) или входа без аккаунта — при любом варианте даётся 14 дней Pro бесплатно
- Новое: левый сайдбар можно раскрывать — рядом с иконками мессенджеров появляются подписи
- Новое: внизу окна теперь видно статус подписки — с какого дня оплачена, сколько дней осталось, и кнопка «Продлить»
- Новая тема оформления «Встроенная» — единый фон окна и скруглённые углы активной вкладки, теперь тема по умолчанию
- Плотность интерфейса (Компактно / Обычно / Комфортно) в настройках теперь по-настоящему меняет размер сайдбара и иконок
- Кнопка «+» добавления мессенджера теперь заранее показывает метку PRO, если бесплатный лимит (3 мессенджера) уже достигнут
- Восстановлена оплата зарубежными картами в личном кабинете на сайте
- Исправлена подсветка активного мессенджера в сайдбаре — теперь мягкое цветное свечение вокруг иконки
- Мелкие визуальные правки: кружки-счётчики непрочитанных, отступы и вёрстка сайдбаров
