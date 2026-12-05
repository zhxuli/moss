"""moss :kill —— 按名字 / 端口找进程并终止。

只有一个命中时直接终止，不再问任何问题；命中多个时只把候选列出来，
等用户（或 AI）用 --pid 指定、或 --all 全部终止，再调一次。
这样它既能给人用，也能给 AI 用 —— AI 答不了菜单。
"""
import json
import os
import shlex
import sys

import psutil

MAX_ROWS = 40

USAGE = """用法：
  moss :kill node              进程名里含 node：唯一命中就直接杀，多个就列出来
  moss :kill 8080              找正在监听 8080 的进程
  moss :kill --pid 1203        直接杀指定 PID（可逗号分隔多个）
  moss :kill node --pid 1203   先按名字找，只杀其中的 1203
  moss :kill node --all        把匹配到的全部杀掉
"""


def _truthy(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in ("1", "true", "yes", "on")


def _split_pids(value):
    out = []
    for piece in str(value or "").replace(";", ",").split(","):
        piece = piece.strip()
        if piece.isdigit():
            out.append(int(piece))
    return out


def _param_text():
    """整串参数：rest 参数会让宿主把原始命令行塞进 MOSS_ARGS。"""
    raw = str(os.environ.get("MOSS_ARGS") or "").strip()
    if raw:
        return raw
    raw = os.environ.get("MOSS_PKG_PARAMS") or ""
    if raw:
        try:
            data = json.loads(raw)
        except Exception:
            data = {}
        if isinstance(data, dict):
            for key in ("args", "query"):
                value = data.get(key)
                if value not in (None, ""):
                    return str(value).strip()
    for arg in sys.argv[1:]:
        if arg in ("-c", "") or arg.endswith(".py"):
            continue
        return arg.strip()
    return ""


def _collect_params():
    """返回 (query, pids, kill_all)。"""
    query = ""
    pids = []
    kill_all = False

    raw = _param_text()
    if raw:
        try:
            tokens = shlex.split(raw)
        except ValueError:
            tokens = raw.split()
        rest = []
        i = 0
        while i < len(tokens):
            token = tokens[i]
            low = token.lower()
            if low in ("--all", "-a"):
                kill_all = True
            elif low in ("--pid", "-p"):
                if i + 1 < len(tokens):
                    pids.extend(_split_pids(tokens[i + 1]))
                    i += 1
            elif low.startswith("--pid="):
                pids.extend(_split_pids(token.split("=", 1)[1]))
            elif low.startswith("pid="):
                pids.extend(_split_pids(token.split("=", 1)[1]))
            elif not low.startswith("-"):
                rest.append(token)
            i += 1
        if rest:
            query = rest[0].strip()

    seen = set()
    unique_pids = []
    for pid in pids:
        if pid not in seen:
            seen.add(pid)
            unique_pids.append(pid)

    return query, unique_pids, kill_all


def _port_map():
    """pid -> 它正在监听的端口集合。读不到就返回空表。"""
    ports = {}
    try:
        connections = psutil.net_connections(kind="inet")
    except (psutil.AccessDenied, OSError):
        return ports
    for conn in connections:
        if conn.pid and conn.status == psutil.CONN_LISTEN:
            try:
                ports.setdefault(conn.pid, set()).add(conn.laddr.port)
            except (AttributeError, TypeError):
                pass
    return ports


def _find_by_port(port):
    pids = []
    try:
        for conn in psutil.net_connections(kind="inet"):
            if conn.status == psutil.CONN_LISTEN and conn.pid:
                try:
                    if conn.laddr.port == port:
                        pids.append(conn.pid)
                except (AttributeError, TypeError):
                    pass
    except psutil.AccessDenied:
        print("读不到网络连接（需要管理员权限），换个方式：moss :kill --pid <PID>")
    except OSError as exc:
        print(f"查询网络连接失败：{exc}")
    procs = []
    for pid in dict.fromkeys(pids):
        try:
            procs.append(psutil.Process(pid))
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    return procs


def _find_by_name(query):
    needle = query.lower()
    procs = []
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            name = proc.info.get("name") or ""
            if name and needle in name.lower():
                procs.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            pass
    return procs


def _describe(proc, ports):
    """一个候选进程的行数据；进程已消失就返回 None。"""
    try:
        pid = proc.pid
        name = proc.name()
        try:
            exe = proc.exe() or ""
        except (psutil.AccessDenied, OSError):
            exe = ""
        try:
            mem = proc.memory_info().rss / (1024 * 1024)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            mem = 0.0
        return {
            "pid": pid,
            "name": name,
            "exe": exe,
            "mem_mb": round(mem, 1),
            "ports": sorted(ports.get(pid, ())),
        }
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return None


def _rows(procs, ports):
    rows = []
    for proc in procs:
        row = _describe(proc, ports)
        if row:
            rows.append(row)
    rows.sort(key=lambda r: (r["name"].lower(), r["pid"]))
    return rows


def _terminate(proc):
    """终止这个进程和它的子进程，返回 (成功?, 子进程数, 说明)。"""
    children = []
    try:
        children = proc.children(recursive=True)
    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
        pass

    for child in children:
        try:
            child.terminate()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass

    try:
        proc.terminate()
    except psutil.NoSuchProcess:
        return True, len(children), "已经退出"
    except psutil.AccessDenied:
        return False, len(children), "权限不足，要以管理员身份运行"

    try:
        proc.wait(timeout=3)
    except psutil.TimeoutExpired:
        return False, len(children), "3 秒内没有退出"
    except psutil.NoSuchProcess:
        pass
    except psutil.AccessDenied:
        return False, len(children), "权限不足，要以管理员身份运行"

    try:
        psutil.wait_procs(children, timeout=3)
    except Exception:
        pass
    return True, len(children), "已终止"


def _kill_rows(rows, procs_by_pid):
    killed, failed = [], []
    for row in rows:
        proc = procs_by_pid.get(row["pid"])
        if proc is None:
            continue
        ok, child_count, reason = _terminate(proc)
        head = f"PID {row['pid']:>7}  {row['name']}"
        if ok:
            extra = f"，连带 {child_count} 个子进程" if child_count else ""
            print(f"  已终止  {head}{extra}")
            killed.append(row["pid"])
        else:
            print(f"  失败    {head}  —— {reason}")
            failed.append(row["pid"])
    return killed, failed


def _write_result(payload):
    path = os.environ.get("MOSS_RESULT_FILE")
    if not path:
        return
    try:
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
    except OSError:
        pass


def _print_candidates(query, rows):
    shown = rows[:MAX_ROWS]
    print(f"匹配 \"{query}\" 的进程有 {len(rows)} 个 —— 一个都没杀。\n")
    print(f"  {'PID':>7}  {'内存':>9}  {'端口':<14} 进程")
    for row in shown:
        ports = ",".join(str(p) for p in row["ports"]) or "-"
        exe = row["exe"] or "(读不到路径，可能要管理员权限)"
        print(f"  {row['pid']:>7}  {row['mem_mb']:>7.1f}MB  {ports:<14} {row['name']}  {exe}")
    if len(rows) > len(shown):
        print(f"\n  另有 {len(rows) - len(shown)} 个没显示。")

    print("\n杀其中一个：")
    for row in shown[:5]:
        print(f"  moss :kill --pid {row['pid']}")
    print(f"\n全部终止：\n  moss :kill {query} --all")


def main():
    query, pids, kill_all = _collect_params()
    ports = _port_map()

    if pids:
        targets = []
        for pid in pids:
            try:
                targets.append(psutil.Process(pid))
            except psutil.NoSuchProcess:
                print(f"PID {pid} 不存在（可能已经退出）。")
            except psutil.AccessDenied:
                print(f"PID {pid} 没有权限操作。")
        if not targets:
            print()
            print(USAGE)
            _write_result({"query": query, "matched": 0, "killed": [], "failed": pids, "candidates": []})
            sys.exit(1)
        rows = _rows(targets, ports)
        print(f"终止 {len(rows)} 个进程：")
        killed, failed = _kill_rows(rows, {p.pid: p for p in targets})
        print(f"\n结果：成功 {len(killed)} 个，失败 {len(failed)} 个。")
        _write_result({
            "query": query, "matched": len(rows), "killed": killed,
            "failed": failed, "candidates": rows,
        })
        sys.exit(0 if not failed else 1)

    if not query:
        print(USAGE)
        sys.exit(1)

    is_port = query.isdigit()
    procs = _find_by_port(int(query)) if is_port else _find_by_name(query)
    rows = _rows(procs, ports)

    if not rows:
        if is_port:
            print(f"没有进程在监听端口 {query}。要找 PID 就用：moss :kill --pid {query}")
        else:
            print(f"没有找到名字里含 \"{query}\" 的进程。")
        _write_result({"query": query, "matched": 0, "killed": [], "failed": [], "candidates": []})
        sys.exit(1)

    by_pid = {p.pid: p for p in procs}

    if len(rows) == 1:
        row = rows[0]
        print(f"唯一命中：PID {row['pid']}  {row['name']}")
        killed, failed = _kill_rows(rows, by_pid)
        print(f"\n结果：成功 {len(killed)} 个，失败 {len(failed)} 个。")
        _write_result({
            "query": query, "matched": 1, "killed": killed,
            "failed": failed, "candidates": rows,
        })
        sys.exit(0 if not failed else 1)

    if kill_all:
        print(f"终止匹配 \"{query}\" 的全部 {len(rows)} 个进程：")
        killed, failed = _kill_rows(rows, by_pid)
        print(f"\n结果：成功 {len(killed)} 个，失败 {len(failed)} 个。")
        _write_result({
            "query": query, "matched": len(rows), "killed": killed,
            "failed": failed, "candidates": rows,
        })
        sys.exit(0 if not failed else 1)

    _print_candidates(query, rows)
    _write_result({
        "query": query, "matched": len(rows), "killed": [],
        "failed": [], "candidates": rows,
    })
    sys.exit(0)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)
