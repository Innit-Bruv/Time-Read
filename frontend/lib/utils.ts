export function formatReadingTime(minutes: number): string {
    if (minutes < 1) return "<1 min";
    return `${Math.round(minutes * 10) / 10} min`;
}
