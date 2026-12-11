import hashlib
import math
import re
from typing import Iterable, List, Set

EMBEDDING_DIM = 384

STOPWORDS = {
    "the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "is",
    "are", "be", "can", "i", "you", "we", "it", "this", "that", "how", "what",
    "do", "does", "from", "by", "at", "as", "into", "your", "my", "our",
}

SYNONYM_GROUPS = [
    {"csv", "import", "spreadsheet", "excel", "upload", "bulk", "categories"},
    {"dns", "cname", "nameserver", "domain", "ssl", "https", "cloudflare", "a-record"},
    {"email", "smtp", "newsletter", "campaign", "forwarder", "deliverability", "dkim", "spf"},
    {"stripe", "payment", "billing", "subscription", "refund", "invoice", "gateway", "paypal"},
    {"webhook", "api", "zapier", "integration", "rest", "token", "endpoint"},
    {"member", "profile", "listing", "directory", "search", "geo", "location", "map"},
    {"design", "theme", "css", "header", "footer", "menu", "widget", "sidebar"},
    {"seo", "sitemap", "meta", "robots", "canonical", "schema"},
]


def tokenize(text: str) -> List[str]:
    words = re.findall(r"[a-z0-9][a-z0-9_-]*", text.lower())
    return [w for w in words if len(w) > 1 and w not in STOPWORDS]


def _expand_tokens(tokens: List[str]) -> List[str]:
    expanded = list(tokens)
    token_set = set(tokens)
    for idx, group in enumerate(SYNONYM_GROUPS):
        if token_set & group:
            expanded.append(f"__topic_{idx}__")
    return expanded


def embed_text(text: str, dim: int = EMBEDDING_DIM) -> List[float]:
    vec = [0.0] * dim
    tokens = _expand_tokens(tokenize(text))
    if not tokens:
        return vec

    for tok in tokens:
        weight = 2.0 if tok.startswith("__topic_") else 1.4
        h1 = int.from_bytes(hashlib.blake2b(tok.encode("utf-8"), digest_size=4).digest(), "little")
        idx1 = h1 % dim
        sign1 = 1.0 if (h1 >> 8) & 1 else -1.0
        vec[idx1] += sign1 * weight

        # Character trigram hashing for morphological robustness (import/importing)
        if not tok.startswith("__topic_") and len(tok) >= 4:
            padded = f"<{tok}>"
            for i in range(len(padded) - 2):
                gram = padded[i : i + 3]
                hg = int.from_bytes(hashlib.md5(gram.encode("utf-8")).digest()[:4], "little")
                vec[hg % dim] += 0.35 if ((hg >> 4) & 1) else -0.35

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


def cosine_similarity(a: Iterable[float], b: Iterable[float]) -> float:
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b):
        dot += x * y
        na += x * x
        nb += y * y
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (math.sqrt(na) * math.sqrt(nb))


def lexical_overlap_score(query: str, document: str) -> float:
    q_tokens: Set[str] = set(tokenize(query))
    if not q_tokens:
        return 0.0
    d_tokens: Set[str] = set(tokenize(document))
    hits = len(q_tokens & d_tokens)
    return hits / len(q_tokens)


def hybrid_similarity(query: str, query_vec: List[float], doc_text: str, doc_vec: List[float]) -> float:
    cos = cosine_similarity(query_vec, doc_vec)
    lex = lexical_overlap_score(query, doc_text)
    return round(0.72 * max(0.0, cos) + 0.28 * lex, 4)
