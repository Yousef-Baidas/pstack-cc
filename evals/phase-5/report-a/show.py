import json,sys
for n in sys.argv[1:]:
    print("=====",n)
    try: print("LOADED:",[json.loads(l).get("file_path") for l in open(f"runs/{n}.log/loaded.jsonl") if l.strip()])
    except FileNotFoundError: print("LOADED: none")
    for l in open(f"runs/{n}.jsonl"):
        e=json.loads(l)
        if e["type"]=="system" and e.get("subtype")=="init": print({k:e.get(k) for k in("model","cwd","mcp_servers","plugins","permissionMode","tools")}, len(e.get("skills",[])))
        if e["type"]=="assistant":
            for c in e["message"]["content"]:
                if c["type"]=="tool_use": print("  TOOL",c["name"],json.dumps(c["input"])[:230])
                elif c["type"]=="text": print("  TEXT",c["text"])
        if e["type"]=="result": print("RESULT",e["subtype"],e["num_turns"],e["duration_ms"]//1000,"s $",round(e["total_cost_usd"],3),"denied:",[d["tool_input"] for d in e["permission_denials"]])
