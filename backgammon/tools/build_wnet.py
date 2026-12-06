"""Build wnet.js from wildbg's ONNX nets (CC0, github.com/carsten-wenderdel/wildbg-training).
Usage: python3 -I tools/build_wnet.py contact.onnx race.onnx > wnet.js
Weights are quantised to int16 per tensor (scale = max|w| / 32767) and embedded as base64."""
import sys, os, base64, array, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wildbg_onnx import load

def pack(path):
    nodes, inits = load(path)
    layers = []
    for n in nodes:
        if n["op"] == "Gemm":
            assert n["attrs"].get("transB", 0) == 1 and n["attrs"].get("alpha", 1.0) == 1.0 and n["attrs"].get("beta", 1.0) == 1.0
            W, B = inits[n["in"][1]], inits[n["in"][2]]
            layers.append({"o": W["dims"][0], "i": W["dims"][1], "W": W["data"], "B": B["data"]})
        elif n["op"] == "HardSigmoid":
            assert abs(n["attrs"].get("alpha") - 1 / 6) < 1e-6 and "beta" not in n["attrs"]
            layers[-1]["a"] = "hs"
        elif n["op"] == "Relu": layers[-1]["a"] = "relu"
        elif n["op"] == "Softmax": layers[-1]["a"] = "softmax"
        else: raise SystemExit("unexpected op " + n["op"])
    blob, meta = array.array("h"), []
    for L in layers:
        m = {"i": L["i"], "o": L["o"], "a": L["a"]}
        for key in ("W", "B"):
            mx = max(abs(x) for x in L[key]) or 1.0
            sc = mx / 32767.0
            blob.extend(int(round(x / sc)) for x in L[key])
            m["s" + key] = sc
        meta.append(m)
    if sys.byteorder != "little": blob.byteswap()
    return meta, base64.b64encode(blob.tobytes()).decode()

cm, cb = pack(sys.argv[1]); rm, rb = pack(sys.argv[2])
tpl = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "wnet_template.js")).read()
sys.stdout.write(tpl.replace("__CONTACT_META__", json.dumps(cm)).replace("__RACE_META__", json.dumps(rm))
                 .replace("__CONTACT_B64__", cb).replace("__RACE_B64__", rb))
