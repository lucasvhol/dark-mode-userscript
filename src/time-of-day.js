// ───────────────────────────── Time of day ─────────────────────────────
let previewDay = null; // while a slider is dragged: show the time of day it belongs to
const minutesOf = time => { const [h, m = 0] = time.split(':').map(Number); return h * 60 + m; };
function isDay() {
    if (previewDay !== null) return previewDay;
    const now = new Date(), t = now.getHours() * 60 + now.getMinutes(), [day, night] = cfg.times.split('|').map(minutesOf);
    return day < night ? t >= day && t < night : t >= day || t < night;
}
const currentMode = () => cfg.dayNight ? +cfg.dayNight.split('|')[isDay() ? 0 : 1] : +cfg.mode;
function setCurrentMode(mode) {
    if (cfg.dayNight) {
        const modes = cfg.dayNight.split('|');
        modes[isDay() ? 0 : 1] = mode;
        save('dayNight', modes.join('|'));
    } else save('mode', mode);
    refresh();
}
let boundaryTimer;
function armDayNightTimer() { // switch over in tabs that stay open
    clearTimeout(boundaryTimer);
    const now = new Date(), t = now.getHours() * 60 + now.getMinutes();
    const next = Math.min(...cfg.times.split('|').map(x => (minutesOf(x) - t + 1440) % 1440 || 1440));
    boundaryTimer = setTimeout(refresh, next * 60000 - now.getSeconds() * 1000 + 500);
}
