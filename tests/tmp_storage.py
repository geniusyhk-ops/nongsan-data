"""파이썬 시험은 모두 이 파일을 맨 먼저 부른다. 저장소를 빈 임시 폴더로 바꾸고, 이미 실제 저장소를 읽은 뒤면 시험을 시작하지 않는다.
(2026-12-26: 다른 시험이 저장소 위치를 먼저 읽어 지어낸 자료가 실제 저장소에 들어간 일이 있었다)"""
import os, sys, tempfile
from pathlib import Path
if "origin_store" in sys.modules and not hasattr(sys, "_nongsan_tmp"): raise RuntimeError("실제 저장소가 이미 연결돼 시험을 시작하지 않습니다")
TMP = getattr(sys, "_nongsan_tmp", None) or tempfile.TemporaryDirectory(); sys._nongsan_tmp = TMP
os.environ["NONGSAN_STORAGE"] = TMP.name; os.environ["DATAGO_KEY"] = "TEST-KEY"
sys.path[:0] = [str(Path(__file__).resolve().parent.parent / x) for x in ("scripts", "ops")]
import origin_store
if origin_store.ROOT != Path(TMP.name): raise RuntimeError("시험용 저장소로 바뀌지 않았습니다")
