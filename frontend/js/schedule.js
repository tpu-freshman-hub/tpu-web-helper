'use strict';

const MONTHS_GENITIVE = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];
const DAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const TYPE_LABELS = { lecture: 'ЛК', practice: 'ПР', lab: 'ЛБ', other: '—' };
const TYPE_TITLES = { lecture: 'Лекция', practice: 'Практика', lab: 'Лабораторная работа', other: 'Другое' };

// --- Фильтр по подгруппам ---
const SUBGROUP_KEY = 'hub8k64:subgroup';
const SUBGROUP_VALUES = ['all', '1', '2', '3'];
const SELECTED_DATE_KEY = 'hub8k64:selected-date';

let selectedSubgroup = loadSubgroup();
let selectedDate = loadSelectedDate(); // Загружаем сохраненный день
let currentWeekData = null; 

// Состояние недель
let weeks = [];
let todayWeekNumber = null;
let shownWeekNumber = null;

// DOM Elements cache
const els = {
    weekContainer: document.getElementById('week-container'),
    dayTabs: document.getElementById('day-tabs'),
    weekInfo: document.getElementById('week-info'),
    roRaspLink: document.getElementById('ro-rasp-link'),
    stateLoading: document.getElementById('state-loading'),
    stateError: document.getElementById('state-error'),
    errorRoRaspLink: document.getElementById('error-ro-rasp-link'),
    btnPrev: document.getElementById('week-prev'),
    btnToday: document.getElementById('week-today'),
    btnNext: document.getElementById('week-next'),
    subgroupHint: document.getElementById('subgroup-hint')
};

// --- Функции для localStorage ---
function loadSubgroup() {
    try {
        const value = localStorage.getItem(SUBGROUP_KEY);
        return SUBGROUP_VALUES.includes(value) ? value : 'all';
    } catch (error) {
        return 'all';
    }
}

function saveSubgroup(value) {
    try {
        localStorage.setItem(SUBGROUP_KEY, value);
    } catch (error) {}
}

function loadSelectedDate() {
    try {
        return localStorage.getItem(SELECTED_DATE_KEY);
    } catch (e) {
        return null;
    }
}

function saveSelectedDate(date) {
    try {
        if (date) {
            localStorage.setItem(SELECTED_DATE_KEY, date);
        } else {
            localStorage.removeItem(SELECTED_DATE_KEY);
        }
    } catch (e) {}
}

// --- Общие утилиты ---
function todayIso() {
    const d = new Date();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${month}-${day}`;
}

function formatDateRange(startStr, endStr) {
    if (!startStr || !endStr) return '';
    const [y1, m1, d1] = startStr.split('-').map(Number);
    const [y2, m2, d2] = endStr.split('-').map(Number);
    const month1 = MONTHS_GENITIVE[m1 - 1];
    const month2 = MONTHS_GENITIVE[m2 - 1];
    if (m1 === m2) return `${d1}–${d2} ${month1}`;
    return `${d1} ${month1} – ${d2} ${month2}`;
}

function buildWeekHeaderLabel(weekObj) {
    if (!weekObj) return 'Загрузка…';
    const parityText = weekObj.parity === 'even' ? 'чётная' : 'нечётная';
    const dateRange = formatDateRange(weekObj.start, weekObj.end);
    return `Неделя ${weekObj.number} · ${parityText} · ${dateRange}`;
}

function raspUrl(number) {
    return `https://ro-rasp.tpu.ru/gruppa_45259/2026/${number}/view.html`;
}

function createSafeLink(text, url) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
}

// --- Логика фильтра ---
function isLessonVisible(lesson) {
    if (selectedSubgroup === 'all') return true;
    if (lesson.subgroup === null || lesson.subgroup === undefined) return true;
    return String(lesson.subgroup) === selectedSubgroup;
}

// --- Создание карточки (с заметками) ---
function createLessonCard(lesson, date) {
    const template = document.querySelector('#lesson-template');
    const card = template.content.firstElementChild.cloneNode(true);

    card.classList.add(`lesson--${lesson.type}`);
    card.querySelector('.lesson__time').textContent = `${lesson.pair} пара · ${lesson.start}–${lesson.end}`;
    card.querySelector('.lesson__title').textContent = lesson.discipline;

    const typeBadge = card.querySelector('.badge--type');
    typeBadge.textContent = TYPE_LABELS[lesson.type] || '—';
    typeBadge.classList.add(`badge--${lesson.type}`);
    typeBadge.title = TYPE_TITLES[lesson.type] || 'Занятие';

    const subBadge = card.querySelector('.badge--subgroup');
    if (lesson.subgroup !== null && lesson.subgroup !== undefined) {
        subBadge.textContent = `Подгр. ${lesson.subgroup}`;
        subBadge.hidden = false;
    } else {
        subBadge.hidden = true;
    }

    const teachersList = card.querySelector('.lesson__teachers');
    if (lesson.teachers && lesson.teachers.length > 0) {
        lesson.teachers.forEach(t => {
            const li = document.createElement('li');
            li.appendChild(t.url ? createSafeLink(t.name, t.url) : document.createTextNode(t.name));
            teachersList.appendChild(li);
        });
    } else { teachersList.hidden = true; }

    const roomsList = card.querySelector('.lesson__rooms');
    if (lesson.rooms && Array.isArray(lesson.rooms) && lesson.rooms.length > 0) {
        lesson.rooms.forEach(r => {
            const li = document.createElement('li');
            li.appendChild((typeof r === 'object' && r.url) ? createSafeLink(r.name, r.url) : document.createTextNode(r));
            roomsList.appendChild(li);
        });
    } else { roomsList.hidden = true; }

    const moodleBtn = card.querySelector('.lesson__moodle');
    if (lesson.moodle_url) {
        moodleBtn.href = lesson.moodle_url;
        moodleBtn.hidden = false;
    } else {
        moodleBtn.hidden = true;
    }

    attachNote(card, noteKey(date, lesson.pair, lesson.discipline));
    return card;
}

// --- Режимы отображения ---
function isDesktopView() {
    return window.matchMedia('(min-width: 1024px)').matches;
}

function updateLayoutMode() {
    if (!els.weekContainer) return;
    
    if (isDesktopView()) {
        els.weekContainer.classList.add('is-desktop-grid');
        document.querySelectorAll('.mobile-day').forEach(d => d.classList.remove('is-selected'));
    } else {
        els.weekContainer.classList.remove('is-desktop-grid');
        
        let activeTab = document.querySelector('.day-tab.is-selected');
        if (!activeTab) {
            activeTab = document.querySelector('.day-tab');
            if (activeTab) activeTab.classList.add('is-selected');
        }
        
        if (activeTab) {
            const date = activeTab.dataset.date;
            const daySection = document.querySelector(`.mobile-day[data-date="${date}"]`);
            if (daySection) {
                daySection.classList.add('is-selected');
            }
        }
    }
}

// --- Отрисовка недели (объединенная) ---
function renderWeek(weekData) {
    if (!weekData) return;

    // 1. Показываем подсказку, если нужно
    if (els.subgroupHint) {
        els.subgroupHint.hidden = weekData.subgroups_marked !== false;
    }

    // 2. Обновляем кнопки подгрупп
    document.querySelectorAll('.toggle-btn[data-subgroup]').forEach(btn => {
        const isSel = btn.dataset.subgroup === selectedSubgroup;
        btn.classList.toggle('is-selected', isSel);
        btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
    });

    els.weekContainer.innerHTML = '';
    els.dayTabs.innerHTML = '';

    const today = todayIso();
    // 3. Восстанавливаем выбранный день
  let defaultDateToSelect = weekData.days[0]?.date; // По умолчанию первый день

  if (selectedDate) {
    // 1. Если такая дата есть в этой неделе — берем её
    if (weekData.days.some(d => d.date === selectedDate)) {
      defaultDateToSelect = selectedDate;
    } else {
      // 2. Если даты нет (перелистнули неделю), ищем день с таким же днем недели (например, среду)
      const oldDayOfWeek = new Date(selectedDate).getDay();
      const sameDayOfWeek = weekData.days.find(d => {
        const [y, m, day] = d.date.split('-').map(Number);
        return new Date(y, m - 1, day).getDay() === oldDayOfWeek;
      });
      if (sameDayOfWeek) {
        defaultDateToSelect = sameDayOfWeek.date;
      }
    }
  } else {
    // 3. Если ничего не выбрано — берем сегодня или понедельник
    defaultDateToSelect = weekData.days.find(d => d.date === today)?.date || weekData.days[0]?.date;
  }

    let todayIndex = -1;

    const headerRow = document.createElement('div');
    headerRow.className = 'grid-row header-row';
    headerRow.innerHTML = '<div class="grid-cell time-header">Время</div>';
    els.weekContainer.appendChild(headerRow);

    const daysData = [];

    weekData.days.forEach((day, index) => {
        // 4. Фильтруем уроки
        const lessons = day.lessons ? day.lessons.filter(isLessonVisible) : [];

        const [y, m, d] = day.date.split('-').map(Number);
        const dateObj = new Date(y, m - 1, d);
        const dayName = DAYS_SHORT[dateObj.getDay()];
        const tabTextDate = `${d}.${m}`;

        // Заголовок колонки (Десктоп)
        const headerCell = document.createElement('div');
        headerCell.className = 'grid-cell day-header';
        if (day.date === today) {
            headerCell.classList.add('is-today-header'); // Оставил ваш класс из 1-го файла
            todayIndex = index;
        }
        headerCell.textContent = `${dayName} ${tabTextDate}`;
        headerRow.appendChild(headerCell);

        // Таб для мобильных
        const tabBtn = document.createElement('button');
        tabBtn.type = 'button';
        tabBtn.className = 'day-tab';
        tabBtn.dataset.date = day.date;
        tabBtn.innerHTML = `<span class="day-tab__name">${dayName}</span><span class="day-tab__date">${tabTextDate}</span>`;
        
        if (day.date === today) {
            tabBtn.classList.add('is-today');
        }

        tabBtn.addEventListener('click', (e) => {
            if (isDesktopView()) return;
            selectedDate = e.currentTarget.dataset.date;
            saveSelectedDate(selectedDate); // Сохраняем день в localStorage
            
            document.querySelectorAll('.day-tab').forEach(t => t.classList.remove('is-selected'));
            document.querySelectorAll('.mobile-day').forEach(d => d.classList.remove('is-selected'));
            
            e.currentTarget.classList.add('is-selected');
            const targetDay = document.querySelector(`.mobile-day[data-date="${selectedDate}"]`);
            if (targetDay) targetDay.classList.add('is-selected');
        });

        els.dayTabs.appendChild(tabBtn);

        // Сохраняем отфильтрованные уроки для десктопной сетки
        daysData.push({ date: day.date, lessons: lessons });

        // Мобильный день
        const mobileDay = document.createElement('section');
        mobileDay.className = 'mobile-day';
        mobileDay.dataset.date = day.date;

        if (lessons.length === 0) {
            const emptyMsg = document.createElement('div');
            emptyMsg.className = 'state-card state-card--empty';
            emptyMsg.innerHTML = `<i class="fa-regular fa-calendar-xmark"></i><p>Пар нет</p>`;
            mobileDay.appendChild(emptyMsg);
        } else {
            let currentPair = null;
            let currentSlot = null;
            lessons.forEach(lesson => {
                if (lesson.pair !== currentPair) {
                    currentPair = lesson.pair;
                    currentSlot = document.createElement('div');
                    currentSlot.className = 'slot';
                    currentSlot.dataset.pair = currentPair;
                    mobileDay.appendChild(currentSlot);
                }
                currentSlot.appendChild(createLessonCard(lesson, day.date));
            });
        }
        els.weekContainer.appendChild(mobileDay);
    });

    // Десктопная сетка
    const allPairs = new Set();
    daysData.forEach(day => day.lessons.forEach(l => allPairs.add(l.pair)));
    const sortedPairs = Array.from(allPairs).sort((a, b) => a - b);

    sortedPairs.forEach(pairNum => {
        const row = document.createElement('div');
        row.className = 'grid-row';
        row.dataset.pair = pairNum;

        const timeCell = document.createElement('div');
        timeCell.className = 'grid-cell time-cell';
        let timeText = `${pairNum} пара`;
        for (const day of daysData) {
            const lesson = day.lessons.find(l => l.pair === pairNum);
            if (lesson) {
                timeText = `${pairNum} пара · ${lesson.start}–${lesson.end}`;
                break;
            }
        }
        timeCell.textContent = timeText;
        row.appendChild(timeCell);

        daysData.forEach((day, colIndex) => {
            const cell = document.createElement('div');
            cell.className = 'grid-cell day-cell';
            if (colIndex === todayIndex) cell.classList.add('is-today-column');

            const dayLessons = day.lessons.filter(l => l.pair === pairNum);
            if (dayLessons.length > 0) {
                const slot = document.createElement('div');
                slot.className = 'slot';
                slot.dataset.pair = pairNum;
                dayLessons.forEach(lesson => slot.appendChild(createLessonCard(lesson, day.date)));
                cell.appendChild(slot);
            }
            row.appendChild(cell);
        });
        els.weekContainer.appendChild(row);
    });

    // Активируем нужный таб (сначала ставим класс, потом обновляем раскладку!)
    const defaultTab = els.dayTabs.querySelector(`.day-tab[data-date="${defaultDateToSelect}"]`);
    const defaultDay = els.weekContainer.querySelector(`.mobile-day[data-date="${defaultDateToSelect}"]`);
    if (defaultTab && defaultDay) {
        defaultTab.classList.add('is-selected');
        defaultDay.classList.add('is-selected');
    }

    updateLayoutMode();
}

// --- Загрузка недели ---
async function loadWeek(number) {
    if (!number) return;
    
    shownWeekNumber = number;
    
    // Обновляем заголовок
    const weekMeta = weeks.find(w => w.number === number);
    if (weekMeta) {
        els.weekInfo.textContent = buildWeekHeaderLabel(weekMeta);
        els.roRaspLink.href = weekMeta.rasp_url || raspUrl(number);
        els.errorRoRaspLink.href = weekMeta.rasp_url || raspUrl(number);
    } else {
        els.weekInfo.textContent = `Неделя ${number}`;
        els.roRaspLink.href = raspUrl(number);
        els.errorRoRaspLink.href = raspUrl(number);
    }

    // Загрузка
    els.stateLoading.hidden = false;
    els.stateError.hidden = true;
    els.weekContainer.hidden = true;
    els.dayTabs.hidden = true;
    
    if (els.btnPrev) els.btnPrev.disabled = true;
    if (els.btnToday) els.btnToday.disabled = true;
    if (els.btnNext) els.btnNext.disabled = true;

    try {
        const response = await fetch(scheduleUrl(number));
        if (!response.ok) throw new Error(`Ошибка загрузки расписания: ${response.status}`);
        
        const weekData = await response.json();
        currentWeekData = weekData; // Сохраняем для фильтра
        
        if (weekData.rasp_url) {
            els.roRaspLink.href = weekData.rasp_url;
            els.errorRoRaspLink.href = weekData.rasp_url;
        }

        renderWeek(weekData);
        
        els.stateLoading.hidden = true;
        els.weekContainer.hidden = false;
        els.dayTabs.hidden = false;
        
    } catch (error) {
        console.error('Ошибка загрузки недели:', error);
        els.stateLoading.hidden = true;
        els.stateError.hidden = false;
    } finally {
        updateNavButtons();
    }
}

function updateNavButtons() {
    if (weeks.length === 0) {
        if (els.btnPrev) els.btnPrev.disabled = true;
        if (els.btnNext) els.btnNext.disabled = true;
        return;
    }
    
    const minWeek = weeks[0].number;
    const maxWeek = weeks[weeks.length - 1].number;
    
    if (els.btnPrev) els.btnPrev.disabled = (shownWeekNumber <= minWeek);
    if (els.btnNext) els.btnNext.disabled = (shownWeekNumber >= maxWeek);
    if (els.btnToday) els.btnToday.disabled = false;
}

// --- Инициализация ---
async function init() {
    // Навешиваем обработчики на подгруппы
    document.querySelectorAll('.toggle-btn[data-subgroup]').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedSubgroup = btn.dataset.subgroup;
            saveSubgroup(selectedSubgroup);
            if (currentWeekData) {
                renderWeek(currentWeekData); // Перерисовываем без fetch
            }
        });
    });

    try {
        const weeksResponse = await fetch(weeksUrl());
        if (!weeksResponse.ok) throw new Error(`Ошибка загрузки недель: ${weeksResponse.status}`);
        
        const weeksData = await weeksResponse.json();
        weeks = weeksData.weeks || [];
        todayWeekNumber = weeksData.current;
        
        if (!todayWeekNumber && weeks.length > 0) {
            todayWeekNumber = weeks[0].number;
        }

        // Обработчики кнопок навигации
        if (els.btnPrev) {
            els.btnPrev.addEventListener('click', () => {
                if (shownWeekNumber > weeks[0].number) loadWeek(shownWeekNumber - 1);
            });
        }
        
        if (els.btnNext) {
            els.btnNext.addEventListener('click', () => {
                if (shownWeekNumber < weeks[weeks.length - 1].number) loadWeek(shownWeekNumber + 1);
            });
        }
        
        if (els.btnToday) {
            els.btnToday.addEventListener('click', () => {
                loadWeek(todayWeekNumber);
            });
        }

        window.addEventListener('resize', updateLayoutMode);
        
        if (todayWeekNumber) {
            await loadWeek(todayWeekNumber);
        } else {
            throw new Error('No current week defined');
        }
        
    } catch (error) {
        console.error('Ошибка инициализации:', error);
        els.stateLoading.hidden = true;
        els.stateError.hidden = false;
        els.weekInfo.textContent = 'Ошибка загрузки списка недель';
    }
}

document.addEventListener('DOMContentLoaded', init);