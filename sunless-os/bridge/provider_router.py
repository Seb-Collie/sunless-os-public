"""Deterministic provider selection. Never contacts a model or reads goals' files."""
import re

AUTOMATIC = frozenset(('auto','codex','grok-build'))

# Prefer the workspace agent when the requested operation may require tools or private context.
WORKSPACE = re.compile(
    r'\b(?:files?|folders?|workspace|repo(?:sitory)?|codebase|scripts?|sql|implement|debug|refactor|'
    r'fix|test|install|deploy|run|terminal|system|readme|github|push|commits?|brows(?:e|ing)|'
    r'research|verif\w*|look up|search|scrap\w*|automat\w*|workflow|publish|post|send|'
    r'accounts?|confidential|private|password|tokens?|api keys?|credentials?)\b'
    r'|(?:https?://|/(?:Users|home|tmp)/|[\w-]+\.(?:js|py|env|json|csv|md)\b)', re.I)
TEXT = re.compile(
    r'^\s*(?:please\s+)?(?:draft|write|rewrite|summari[sz]e|explain|rephrase|translate|'
    r'brainstorm|polish|outline|reply with|proofread)\b', re.I)


def choose_provider(requested, goal, grok_ready=False, previous=None, previous_reason=None):
    if requested not in AUTOMATIC:
        raise ValueError('Unsupported provider')
    if requested != 'auto':
        return requested, 'Manually selected for this goal.'
    if previous in ('codex','grok-build'):
        return previous, previous_reason or 'Kept the provider selected on the first attempt.'
    if WORKSPACE.search(goal):
        return 'codex', 'This looks like work that needs workspace context, tools, or action.'
    if TEXT.search(goal):
        if grok_ready:
            return 'grok-build', 'This looks like a text-only request. No files or tools are needed.'
        return 'codex', 'Grok Build was not set up, so Sunless picked Codex before sending.'
    return 'codex', 'The goal is not clearly text-only, so Sunless chose the workspace agent.'
