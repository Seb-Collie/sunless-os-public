"""Declarative foundation, not an MCP transport or a permission grant."""
from dataclasses import dataclass

OPERATIONS = frozenset({'respond_text', 'read_workspace', 'write_workspace', 'delegate'})


@dataclass(frozen=True)
class Capabilities:
    name: str
    operations: frozenset[str] = frozenset()

    def __post_init__(self):
        if not self.name or not self.operations <= OPERATIONS:
            raise ValueError('Invalid provider capability declaration')

    def supports(self, operation):
        return operation in self.operations


PROVIDERS = {
    'codex': Capabilities('Codex',frozenset({'respond_text','read_workspace','write_workspace','delegate'})),
    'grok-build': Capabilities('Grok Build',frozenset({'respond_text'})),
}


def provider_supports(provider_id, operation):
    provider=PROVIDERS.get(provider_id)
    return bool(provider and provider.supports(operation))
