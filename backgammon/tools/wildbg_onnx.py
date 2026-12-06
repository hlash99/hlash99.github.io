import sys, struct, json, array
def varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 0x7f) << s; s += 7
        if c < 0x80: return r, i
def fields(b):
    i = 0
    while i < len(b):
        k, i = varint(b, i); f, w = k >> 3, k & 7
        if w == 0: v, i = varint(b, i)
        elif w == 2: n, i = varint(b, i); v = b[i:i+n]; i += n
        elif w == 5: v = b[i:i+4]; i += 4
        elif w == 1: v = b[i:i+8]; i += 8
        else: raise ValueError(w)
        yield f, w, v
def tensor(b):
    t = {"dims": [], "name": "", "raw": None, "floats": []}
    for f, w, v in fields(b):
        if f == 1:
            if w == 0: t["dims"].append(v)
            else:
                j = 0
                while j < len(v): d, j = varint(v, j); t["dims"].append(d)
        elif f == 2: t["type"] = v
        elif f == 8: t["name"] = bytes(v).decode()
        elif f == 9: t["raw"] = bytes(v)
        elif f == 4:
            if w == 2: t["floats"] += list(struct.unpack("<%df" % (len(v)//4), v))
            else: t["floats"].append(struct.unpack("<f", v)[0])
    assert t.get("type") == 1, t.get("type")
    data = array.array("f"); 
    if t["raw"] is not None: data.frombytes(t["raw"])
    else: data.extend(t["floats"])
    n = 1
    for d in t["dims"]: n *= d
    assert len(data) == n, (len(data), t["dims"])
    t["data"] = data; return t
def node(b):
    n = {"in": [], "out": [], "op": "", "attrs": {}}
    for f, w, v in fields(b):
        if f == 1: n["in"].append(bytes(v).decode())
        elif f == 2: n["out"].append(bytes(v).decode())
        elif f == 4: n["op"] = bytes(v).decode()
        elif f == 5:
            a = {}
            for g, w2, u in fields(v):
                if g == 1: a["name"] = bytes(u).decode()
                elif g == 2: a["f"] = struct.unpack("<f", u)[0]
                elif g == 3: a["i"] = u
            n["attrs"][a.get("name")] = a.get("f", a.get("i"))
    return n
def load(path):
    b = memoryview(open(path, "rb").read())
    graph = [v for f, w, v in fields(b) if f == 7][0]
    nodes = [node(v) for f, w, v in fields(graph) if f == 1]
    inits = {}
    for f, w, v in fields(graph):
        if f == 5: t = tensor(v); inits[t["name"]] = t
    return nodes, inits
if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    nodes, inits = load(src)
    for n in nodes: print(n["op"], n["in"], "->", n["out"], n["attrs"])
    for k, t in inits.items(): print("init", k, t["dims"])
    layers = []
    blob = array.array("f")
    for n in nodes:
        if n["op"] == "Gemm":
            W, B = inits[n["in"][1]], inits[n["in"][2]]
            assert n["attrs"].get("transB", 0) == 1 and n["attrs"].get("alpha", 1.0) == 1.0 and n["attrs"].get("beta", 1.0) == 1.0, n["attrs"]
            layers.append({"out": W["dims"][0], "in": W["dims"][1], "act": None})
            blob.extend(W["data"]); blob.extend(B["data"])   # W row-major [out][in], then bias
        elif n["op"] in ("HardSigmoid", "Relu", "Softmax"):
            layers[-1]["act"] = n["op"]; layers[-1]["attrs"] = n["attrs"]
        else: raise SystemExit("unexpected op " + n["op"])
    open(out + ".f32", "wb").write(blob.tobytes())
    json.dump(layers, open(out + ".json", "w"))
    print(layers, len(blob))
