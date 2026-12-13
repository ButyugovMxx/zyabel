PROJECT_CHANNELS = (
    {
        "title": "Linux",
        "symbol": "/dev",
        "color": "#dbfa82",
        "subtitle": "Блочное устройство",
        "position": 22,
        "examples": (
            {"name": "Запись блока"},
            {"name": "Чтение сектора"},
            {"name": "Блок для /dev"},
        ),
    },
    {
        "title": "Android",
        "symbol": "☼",
        "color": "#8de4e4",
        "subtitle": "Прогноз погоды",
        "position": 50,
        "examples": (
            {"name": "Прогноз дождя"},
            {"name": "Температура"},
            {"name": "Обновление погоды"},
        ),
    },
    {
        "title": "RISC-V",
        "symbol": "RV",
        "color": "#d6b3ff",
        "subtitle": "Перенос библиотеки",
        "position": 78,
        "examples": (
            {"name": "Инструкция ADDI"},
            {"name": "Команда LOAD"},
            {"name": "Вызов RV64"},
        ),
    },
)

TCP_IP_CHANNELS = (
    {
        "title": "Прикладной",
        "symbol": "APP",
        "color": "#dbfa82",
        "subtitle": "Application",
        "position": 15,
        "examples": (
            {"name": "HTTP", "hint": "Протокол обмена запросами и ответами между клиентом и веб-сервером."},
            {"name": "DNS", "hint": "Система доменных имён, по которой приложения узнают IP-адреса."},
            {"name": "DHCP", "hint": "Автоматически выдаёт устройствам IP-адреса и другие настройки сети. Работает поверх UDP."},
        ),
    },
    {
        "title": "Транспортный",
        "symbol": "↔",
        "color": "#8de4e4",
        "subtitle": "Transport",
        "position": 38,
        "examples": (
            {"name": "TCP", "hint": "Надёжно передаёт поток байтов между приложениями."},
            {"name": "UDP", "hint": "Передаёт дейтаграммы без гарантии доставки."},
        ),
    },
    {
        "title": "Сетевой",
        "symbol": "IP",
        "color": "#d6b3ff",
        "subtitle": "Internet",
        "position": 62,
        "examples": (
            {"name": "IP", "hint": "Задаёт адресацию и доставку пакетов между сетями."},
            {"name": "ICMP", "hint": "Передаёт диагностические сообщения и ошибки IP."},
            {"name": "TTL", "hint": "Поле заголовка IPv4, которое уменьшается на каждом маршрутизаторе."},
        ),
    },
    {
        "title": "Канальный",
        "symbol": "LAN",
        "color": "#ffce91",
        "subtitle": "Сетевой доступ",
        "position": 85,
        "examples": (
            {"name": "ARP", "hint": "Узнаёт MAC-адрес по адресу IPv4 в локальной сети."},
            {"name": "IEEE 802.3", "hint": "Семейство стандартов Ethernet."},
            {"name": "VLAN", "hint": "Виртуальная локальная сеть. Для маркировки кадров Ethernet используется IEEE 802.1Q."},
        ),
    },
)

TCP_IP_DISTRACTORS = ("nHG", "zbl", "pplzn")
TCP_IP_DISTRACTOR_SLOTS = ((4, 6), (9, 11), (14, 16))
