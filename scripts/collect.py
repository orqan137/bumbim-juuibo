"""GitHub Actions에서 10분마다 실행: 실시간 주차 1건 기록, 공연일정(이번 달부터 3개월) 갱신, data.js 재생성."""
import datetime as T, json, os, subprocess, sys, urllib.request
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data")
PARKING = "https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504"  # 기관이 공개한 키
EVENTS = "https://www.ksponco.or.kr/olympicpark/eventInfo/eventInfoListAjax.es"
KST = T.timezone(T.timedelta(hours=9))


def get(url, body=None):
    req = urllib.request.Request(url, data=body, headers={"User-Agent": "bumbim-juuibo/1.0", **({"Content-Type": "application/json;charset=UTF-8"} if body else {})})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8")


def save(path, body):
    f = NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False)
    pending = Path(f.name)
    try:
        with f:
            f.write(body)
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def check_calendar(body, month):
    groups = json.loads(body)
    if not isinstance(groups, list) or not any(isinstance(group, list) for group in groups):
        raise ValueError("expected event groups")
    for group in groups:
        if group is None:
            continue
        if not isinstance(group, list):
            raise ValueError("expected event list")
        for item in group:
            if not isinstance(item, dict) or not str(item.get("evtSeq")).isdigit():
                raise ValueError("invalid event id")
            if not isinstance(item.get("title"), str) or not all(
                isinstance(item.get(key) or "", str) for key in ("plc", "tm")
            ):
                raise ValueError("invalid event details")
            begin, end = (T.date.fromisoformat(str(item[key])[:10]) for key in ("beginDt", "endDt"))
            if end < begin:
                raise ValueError("reversed event dates")
            if not begin.strftime("%Y%m") <= month <= end.strftime("%Y%m"):
                raise ValueError("event does not overlap the requested month")


def collect(directory, now):
    try:
        value = str(json.loads(get(PARKING))[0]["parking_sum"]).strip()
        if not value.isascii() or not value.isdigit():
            raise ValueError("invalid parking count")
    except Exception as e:  # 실패해도 기록은 남김
        print("parking error", e)
        value = "NA"
    with (directory / "parking_log.csv").open("a", encoding="utf-8") as log:
        if not log.tell():
            log.write("ts_kst,parking_sum\n")
        log.write(f"{now:%Y-%m-%dT%H:%M},{value}\n")

    # The first scheduled job of an hour can start well past minute 10.
    marker = directory / "events_hour.txt"
    hour = now.strftime("%Y-%m-%dT%H")
    if marker.exists() and marker.read_text(encoding="utf-8") == hour:  # 공연일정은 한 시간에 한 번만 갱신
        return
    events = directory / "events"
    events.mkdir(exist_ok=True)
    complete = True
    for k in range(3):
        year_offset, month = divmod(now.month - 1 + k, 12)
        ym = f"{now.year + year_offset}{month + 1:02d}"
        try:
            body = get(EVENTS, json.dumps({"nowYM": ym, "plcCd": ""}).encode())
            check_calendar(body, ym)
            save(events / f"m{ym}.json", body)
        except Exception as e:
            complete = False
            print("events error", ym, e)
    if complete:
        save(marker, hour)


if __name__ == "__main__":
    collect(Path(D), T.datetime.now(KST))
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_data.py")], check=True)
