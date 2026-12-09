"""Deterministic terminal review for one existing orchestration round."""
from collections import Counter


def review_batch(assignments, results, validate_result):
    expected = {task['taskId'] for task in assignments}
    rows = [result for result in results if isinstance(result, dict) and isinstance(result.get('taskId'), str)]
    counts = Counter(result['taskId'] for result in rows)
    by_id = {result['taskId']: result for result in rows}
    invalid = len(results) != len(assignments) or any(key not in expected for key in counts)
    detail, artifacts = [], []
    for task in assignments:
        key, title = task['taskId'], task['title']
        if counts[key] != 1:
            detail.append(title + ': missing or duplicate assignment result.')
            invalid = True
            continue
        try:
            result = validate_result(by_id[key])
        except (ValueError, OSError, TypeError, RuntimeError):
            detail.append(title + ': reported output could not be verified.')
            invalid = True
            continue
        detail.append(title + ': ' + result['summary'])
        artifacts.extend(result['artifacts'])
        invalid = invalid or result['status'] != 'complete'
    if invalid:
        detail.insert(0, 'Stopped after review. Check the assignments before retrying; no work was automatically repeated.')
    return ('failed' if invalid else 'complete', '\n\n'.join(detail), list(dict.fromkeys(artifacts)))
