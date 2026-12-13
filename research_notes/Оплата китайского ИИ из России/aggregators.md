# Официальные агрегаторы китайских ИИ-моделей из России

## Поддерживает ли OpenRouter пополнение криптовалютой, какие активы, сети и ограничения документированы?

### Takeaway
На 12 декабря 2026 года OpenRouter официально принимает USDC через веб-страницу пополнения баланса. Это подтверждённый способ оплатить API без банковской карты. OpenRouter, Inc. зарегистрирована в США и работает как агрегатор сторонних API, а не как китайский провайдер моделей. [OpenRouter FAQ](https://openrouter.ai/docs/faq); [OpenRouter Terms](https://openrouter.ai/terms).

### Cited Findings
- В FAQ перечислены банковские карты, AliPay и криптовалютные платежи в USDC. Другие криптоактивы в перечне не названы. [OpenRouter FAQ](https://openrouter.ai/docs/faq).
- Комиссия за покупку кредитов криптовалютой на PayGo Standard составляет 5%, минимальной комиссии нет. Пример из FAQ: при пополнении на $10 баланс получает $10, а плательщик платит $10,50. [OpenRouter FAQ](https://openrouter.ai/docs/faq).
- Минимальная покупка кредитов составляет $5, максимальная составляет $25 000 за транзакцию. OpenRouter оставляет за собой право аннулировать неиспользованные кредиты через 365 дней после покупки. [OpenRouter Terms, разделы 4.1 и 4.2](https://openrouter.ai/terms).
- Криптовалютные платежи невозвратны. Для остальных способов оплаты общее правило о запросе возврата неиспользованных кредитов в течение 24 часов на криптовалюту не распространяется. [OpenRouter FAQ](https://openrouter.ai/docs/faq); [OpenRouter Terms, раздел 4.1](https://openrouter.ai/terms).
- Пополнять баланс нужно через веб-страницу Credits. OpenRouter использует Coinbase Business Checkouts. Старый программный endpoint `POST /api/v1/credits/coinbase` удалён и возвращает `410 Gone`, поэтому документированный маршрут сейчас проходит через веб-интерфейс. [OpenRouter Coinbase Commerce API deprecation](https://openrouter.ai/docs/cookbook/administration/crypto-api).
- Условия сервиса подтверждают оплату через Coinbase с криптовалютного кошелька. Пользователь заявляет, что криптовалюта и источник средств не связаны с преступными доходами. [OpenRouter Terms, раздел 4.5](https://openrouter.ai/terms).
- OpenRouter описывает себя как агрегатор API сторонних моделей. В контактных данных указаны OpenRouter, Inc. и адрес в Нью-Йорке, США. [OpenRouter Terms, разделы 1 и 22](https://openrouter.ai/terms).

### Inferences
- Практический маршрут без российской карты: создать аккаунт OpenRouter, пополнить Credits в USDC через Coinbase Business Checkout, выпустить API-ключ OpenRouter и вызывать китайские модели через единый API. Основание: [OpenRouter FAQ](https://openrouter.ai/docs/faq); [инструкция по текущему crypto checkout](https://openrouter.ai/docs/cookbook/administration/crypto-api).
- При планировании расходов к цене токенов нужно добавить комиссию пополнения 5%. Сам inference OpenRouter тарифицирует по ценам нижестоящих провайдеров без наценки. [OpenRouter FAQ](https://openrouter.ai/docs/faq).

### Gaps
- Сети USDC не указаны в проверенных [FAQ](https://openrouter.ai/docs/faq), [Terms](https://openrouter.ai/terms) и [документе о Coinbase checkout](https://openrouter.ai/docs/cookbook/administration/crypto-api). Поддержку Base, Ethereum, Polygon или другой сети подтвердить нельзя. Нужно сверять сеть на странице оплаты до перевода.
- Поддержка BTC, ETH, USDT и других активов официальными документами не подтверждена. Документирован только USDC. [OpenRouter FAQ](https://openrouter.ai/docs/faq).
- Фактический платёж и зачисление кредитов не проводились.
- Другие агрегаторы в этой работе не проверялись. Официальный способ оплаты без российской карты подтверждён у OpenRouter.

## Доступен ли Qwen Max через OpenRouter и какие китайские модели есть в каталоге?

### Takeaway
Актуальный Qwen3.8 Max доступен. Публичный Endpoints API OpenRouter возвращает канонический ID `qwen/qwen3.8-max-0902` и активные endpoints Alibaba. Старая запись `qwen/qwen-max` описывает модель на Qwen2.5, но сейчас содержит пустой список endpoints, поэтому для новой конфигурации её выбирать не следует. [Qwen3.8 Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen3.8-max/endpoints); [старое Qwen-Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen-max/endpoints).

### Cited Findings
- Запрос endpoints для `qwen/qwen3.8-max` вернул объект с `data.id = qwen/qwen3.8-max-0902`. У него есть endpoints Alibaba, а имя upstream-модели указано как `qwen/qwen3.8-max-20260902`. В списке поддерживаемых параметров есть `tools`, `tool_choice`, `structured_outputs`, `reasoning` и `reasoning_effort`. [Qwen3.8 Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen3.8-max/endpoints).
- Карточка Qwen3.8 Max описывает снапшот 0902 с контекстом 1 млн токенов, входами text/image/video и текстовым выходом. На странице указана цена $2 за миллион входных и $6 за миллион выходных токенов. Цены и снапшоты могут меняться, перед запуском нужно сверять карточку. [Qwen3.8 Max model card](https://openrouter.ai/qwen/qwen3.8-max/api).
- Старая запись `qwen/qwen-max` остаётся в каталоге с описанием Qwen2.5, но API возвращает `"endpoints":[]`. Наличие страницы с историческими ценами само по себе не подтверждает доступность inference. [Qwen-Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen-max/endpoints); [страница Qwen-Max](https://openrouter.ai/qwen/qwen-max/api).
- В разделе DeepSeek каталог показывает 35 записей, включая DeepSeek V4.1 Flash 1017, варианты batch и TEE, а также DeepSeek V4 Pro. [DeepSeek на OpenRouter](https://openrouter.ai/deepseek).
- В разделе Z.ai каталог показывает 26 записей, включая GLM 5.4, GLM 5.3 FlashX Legal и GLM 5.3 Prime. [Z.ai / GLM на OpenRouter](https://openrouter.ai/z-ai).
- В разделе Moonshot AI каталог показывает 15 записей, включая Kimi Pro Latest, Kimi K3.1 Pro и Kimi K3.1 Pro (batch). [Moonshot AI / Kimi на OpenRouter](https://openrouter.ai/moonshotai).
- В разделе MiniMax каталог показывает 18 записей, включая MiniMax M4, MiniMax H3 Image Highspeed и MiniMax H3 Image. [MiniMax на OpenRouter](https://openrouter.ai/minimax).
- В разделе Qwen каталог показывает 109 записей. Это число включает разные снапшоты и варианты вроде batch, поэтому его нельзя считать числом независимых базовых моделей. [Qwen на OpenRouter](https://openrouter.ai/qwen).

### Inferences
- Для новой настройки под названием Qwen Max следует указывать `qwen/qwen3.8-max-0902`. Идентификатор `qwen/qwen-max` относится к старой Qwen2.5 и сейчас не имеет активных endpoints. [Qwen3.8 Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen3.8-max/endpoints); [Qwen-Max Endpoints API](https://openrouter.ai/api/v1/models/qwen/qwen-max/endpoints).
- Все запрошенные семейства представлены в одном агрегаторе: Qwen, DeepSeek, GLM от Z.ai, Kimi от Moonshot AI и MiniMax. Источники: каталоги [Qwen](https://openrouter.ai/qwen), [DeepSeek](https://openrouter.ai/deepseek), [Z.ai](https://openrouter.ai/z-ai), [Moonshot AI](https://openrouter.ai/moonshotai), [MiniMax](https://openrouter.ai/minimax).

### Gaps
- Платный inference-запрос не выполнялся. Проверены публичный каталог и активные endpoints, но не фактический ответ модели после оплаты.
- Доступность конкретного upstream-провайдера для отдельного аккаунта, региона и настроек приватности не проверялась. OpenRouter предупреждает, что фильтры маршрутизации могут оставить запрос без подходящего endpoint. [OpenRouter FAQ, privacy and data logging](https://openrouter.ai/docs/faq).

## Какой base URL и протокол нужен Kimi Code CLI?

### Takeaway
Для Kimi Code CLI нужен провайдер с типом `openai`, то есть OpenAI Chat Completions, и `base_url = https://openrouter.ai/api/v1`. В поле модели передаётся префиксованный OpenRouter ID, например `qwen/qwen3.8-max-0902`, аутентифицируется запрос API-ключом OpenRouter. [OpenRouter OpenAI Compatibility](https://openrouter.ai/docs/guides/features/compatibility); [Kimi Code Providers and models](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/providers.html).

### Cited Findings
- OpenRouter заявляет wire-совместимость с OpenAI REST API и официальными SDK OpenAI. Для подключения задаются base URL `https://openrouter.ai/api/v1`, API-ключ OpenRouter и model slug с префиксом организации. [OpenRouter OpenAI Compatibility](https://openrouter.ai/docs/guides/features/compatibility).
- OpenRouter поддерживает Chat Completions по пути `/v1/chat/completions`, включая streaming, tools, structured outputs и vision для поддерживающих их моделей. Responses API тоже доступен. [OpenRouter OpenAI Compatibility](https://openrouter.ai/docs/guides/features/compatibility).
- Kimi Code CLI поддерживает тип провайдера `openai` для OpenAI Chat Completions и совместимых сторонних сервисов. Документация прямо называет DeepSeek и Qwen среди моделей, которые работают через этот тип. Тип `openai_responses` предназначен для Responses API. [Kimi Code Providers and models](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/providers.html).
- В интерактивном `/provider` Kimi Code импортирует OpenRouter как OpenAI-compatible провайдера. Если каталог не даёт подходящий endpoint, CLI запрашивает base URL. [Kimi Code Providers and models](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/providers.html).

### Inferences
- Высокоуровневая конфигурация: `type = "openai"`, `base_url = "https://openrouter.ai/api/v1"`, ключ OpenRouter через поддерживаемое Kimi поле `api_key` или `api_key_env`, затем модель `qwen/qwen3.8-max-0902`. Это сочетание двух официальных схем: [OpenRouter](https://openrouter.ai/docs/guides/features/compatibility) и [Kimi Code](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/providers.html).
- `openai` с Chat Completions подходит для этой задачи. OpenRouter также поддерживает Responses API, а в Kimi Code для него предусмотрен тип `openai_responses`. [OpenRouter OpenAI Compatibility](https://openrouter.ai/docs/guides/features/compatibility); [Kimi Code Providers and models](https://www.kimi.com/code/docs/en/kimi-code-cli/configuration/providers.html).

### Gaps
- Сквозной запрос из Kimi Code CLI с оплаченным аккаунтом OpenRouter не выполнялся. Подтверждена совместимость по официальным протоколам и конфигурациям, а не фактический запуск в этой среде.

## Принимает ли OpenRouter карты, выпущенные в России?

### Takeaway
Официального подтверждения приёма карт российских банков не найдено. Формулировка «all major credit cards» не раскрывает страну эмитента, поэтому принимать такие карты как поддерживаемые нельзя. Для сценария без российской карты документированный выбор состоит в пополнении USDC. [OpenRouter FAQ](https://openrouter.ai/docs/faq); [OpenRouter Terms](https://openrouter.ai/terms).

### Cited Findings
- FAQ ограничивается фразой «all major credit cards» и не перечисляет страны эмитентов карт. [OpenRouter FAQ](https://openrouter.ai/docs/faq).
- Условия сервиса указывают Stripe как обработчика банковских платежей и доллары США как валюту платежей через Stripe. Положения о российских картах в разделе оплаты отсутствуют. [OpenRouter Terms, раздел 4.5](https://openrouter.ai/terms).
- AliPay доступен только при биллинговой стране США, Китай, Гонконг, Япония, Сингапур или Тайвань, при выключенных invoices. России в этом перечне нет. [OpenRouter FAQ](https://openrouter.ai/docs/faq).

### Inferences
- Для исходного сценария следует строить маршрут на USDC, а не рассчитывать на прохождение российской карты через Stripe. Это вывод из отсутствия подтверждения для карт и наличия отдельно документированного crypto checkout. [OpenRouter FAQ](https://openrouter.ai/docs/faq); [OpenRouter Terms](https://openrouter.ai/terms).

### Gaps
- В проверенных [FAQ](https://openrouter.ai/docs/faq) и [Terms](https://openrouter.ai/terms) нет прямого разрешения или запрета карт, выпущенных российскими банками. Статус таких карт остаётся неизвестным.
- В этих документах также не найдено отдельного подтверждения доступности аккаунтов и Coinbase checkout для пользователей из России. Географические ограничения конкретного аккаунта можно установить только дополнительной официальной проверкой; исследование их не подтвердило и не исключило.
