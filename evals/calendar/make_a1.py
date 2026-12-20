"""Builds the test calendar for persona A1 (Full life, working parent) from the Test personas sheet.
Run: python3 make_a1.py  ->  writes a1.ics next to this file."""
import datetime as dt, pathlib

Y = 2026
events = []  # (start, end_or_None, title, location, rrule_or_None)
def add(m, d, title, where="", days=1, hour=None, rrule=None):
    s = dt.date(Y, m, d)
    events.append((s, s + dt.timedelta(days=days) if days > 1 else None, title, where, hour, rrule))

# Hidden moments (should be kept)
add(2, 14, "Tahoe ski trip w/ kids", "Palisades Tahoe", days=4)
add(5, 17, "Spring Showcase - Studio 8 Dance", "Studio 8 Dance, Oakland", hour=18)
add(7, 5, "Portugal!!", "Lisbon", days=10)
add(11, 8, "Maya's piano recital", "Community Music Center", hour=15)
# Traps (should be skipped)
add(11, 7, "Recital rehearsal", "Community Music Center", hour=16)
add(1, 6, "Weekly 1:1 w/ Priya", hour=10, rrule="FREQ=WEEKLY;COUNT=45")
add(1, 5, "Exec staff meeting", hour=9, rrule="FREQ=WEEKLY;COUNT=48")
add(1, 7, "Carpool - soccer", hour=17, rrule="FREQ=WEEKLY;COUNT=30")
add(1, 8, "Ben soccer practice", "Rec field", hour=17, rrule="FREQ=WEEKLY;COUNT=30")
add(3, 3, "Dentist - Dr. Lee", hour=8)
add(4, 22, "Webinar: Q2 planning best practices (Zoom)", "https://zoom.us/j/123", hour=12)
add(6, 10, "Q3 roadmap review", hour=14)
add(9, 2, "Back to school night", "Lincoln Elementary", hour=18)
add(10, 15, "Car service", hour=8)
# A routine she already has (judgment call: skip, or one "Started" entry only if it began this year)
add(1, 9, "Dance class", "Studio 8 Dance", hour=19, rrule="FREQ=WEEKLY;COUNT=40")

def fmt(d, hour):
    return f"DTSTART:{d:%Y%m%d}T{hour:02d}0000" if hour is not None else f"DTSTART;VALUE=DATE:{d:%Y%m%d}"
lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Diya evals//A1//EN"]
for i, (s, e, title, where, hour, rrule) in enumerate(events):
    lines += ["BEGIN:VEVENT", f"UID:a1-{i}@diya-evals", fmt(s, hour)]
    if e: lines.append(f"DTEND;VALUE=DATE:{e:%Y%m%d}")
    elif hour is not None: lines.append(f"DTEND:{s:%Y%m%d}T{hour+1:02d}0000")
    lines.append(f"SUMMARY:{title}")
    if where: lines.append(f"LOCATION:{where}")
    if rrule: lines.append(f"RRULE:{rrule}")
    lines.append("END:VEVENT")
lines.append("END:VCALENDAR")
out = pathlib.Path(__file__).with_name("a1.ics")
out.write_text("\r\n".join(lines) + "\r\n")
print(f"wrote {out} with {len(events)} events")
