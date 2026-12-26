"""프로그램 하나를 메모리 한도 안에서 돌리고 최대 사용량을 잰다(윈도우 전용). 한도를 넘으면 그 프로그램은 메모리 부족으로 실패한다.
사용: python tests/memory_limit.py 512 python scripts/cloud.py run
한도는 '커밋한 메모리'에 건다. 리눅스 서버의 실제 사용량(RSS) 한도와 똑같지는 않고 보통 조금 더 빡빡하다. 자식까지 합친 양이다."""
import ctypes, subprocess, sys, time
from ctypes import wintypes as w

class Basic(ctypes.Structure): _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("flags", w.DWORD), ("mn", ctypes.c_size_t), ("mx", ctypes.c_size_t), ("n", w.DWORD), ("aff", ctypes.c_size_t), ("pri", w.DWORD), ("sch", w.DWORD)]
class Ext(ctypes.Structure): _fields_ = [("basic", Basic), ("io", ctypes.c_uint64 * 6), ("proc", ctypes.c_size_t), ("job", ctypes.c_size_t), ("peak_proc", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]

def main(mb, cmd):
    k = ctypes.WinDLL("kernel32", use_last_error=True); k.CreateJobObjectW.restype = w.HANDLE; k.OpenProcess.restype = w.HANDLE
    for f, t in (("AssignProcessToJobObject", [w.HANDLE, w.HANDLE]), ("SetInformationJobObject", [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]), ("QueryInformationJobObject", [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.c_void_p])): getattr(k, f).argtypes = t
    job = k.CreateJobObjectW(None, None); x = Ext(); x.basic.flags = 0x200; x.job = mb * 2**20              # JOB_OBJECT_LIMIT_JOB_MEMORY
    if mb and not k.SetInformationJobObject(job, 9, ctypes.byref(x), ctypes.sizeof(x)): raise ctypes.WinError(ctypes.get_last_error())
    t = time.time(); p = subprocess.Popen(cmd)
    if not k.AssignProcessToJobObject(job, int(p._handle)): p.kill(); raise ctypes.WinError(ctypes.get_last_error())
    code = p.wait(); y = Ext(); k.QueryInformationJobObject(job, 9, ctypes.byref(y), ctypes.sizeof(y), None)
    print(f"끝난 코드 {code}, 한도 {mb or '없음'}MB, 최대 {y.peak_job / 2**20:.0f}MB, {time.time() - t:.0f}초", file=sys.stderr); return code

if __name__ == "__main__": sys.exit(main(int(sys.argv[1]), sys.argv[2:]))
