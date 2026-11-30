p = 'client/src/engine/displayFields.js'
s = open(p).read()
old = "'triangle-value', 'solutions-in-interval']);"
assert old in s
s = s.replace(old, "'triangle-value', 'solutions-in-interval', 'factors-defined', 'part-derivatives', 'rule-statement', 'rule-expansion', 'substitution-into-derivative']);", 1)
open(p, 'w').write(s)

p = 'client/src/components/markedPageTeacher.js'
s = open(p).read()
old = "'check-values-list': 'checkValuesList', 'figure-label': 'figureLabel', 'point-on-curve': 'pointOnCurve', 'exact-value': 'exactValue', 'binomial-coefficient': 'binomialCoefficient', 'triangle-value': 'triangleValue', 'solutions-in-interval': 'solutionsInInterval'"
assert old in s
s = s.replace(old, old + ",\n  // the style pass (engine/styleProofs.js): the lines around the working\n  'factors-defined': 'factors', 'part-derivatives': 'differentiation', 'rule-statement': 'ruleStatement', 'rule-expansion': 'differentiation', 'substitution-into-derivative': 'substitution'", 1)
open(p, 'w').write(s)

p = 'server/test/real-photo-defects-check.mjs'
s = open(p).read()
old = "'condition-stated': 'Condition stated', 'derivative-of-function': 'Correct derivative', 'conclusion-extremum': 'Correct maximum or minimum', 'check-values-list': 'Values to check listed', 'figure-label': 'Label on the sketch', 'point-on-curve': 'Point on the curve'\n  };"
assert old in s
new = "'condition-stated': 'Condition stated', 'derivative-of-function': 'Correct derivative', 'conclusion-extremum': 'Correct maximum or minimum', 'check-values-list': 'Values to check listed', 'figure-label': 'Label on the sketch', 'point-on-curve': 'Point on the curve',\n    'exact-value': 'Correct exact value', 'binomial-coefficient': 'Correct binomial coefficient', 'triangle-value': 'Correct value for the triangle', 'solutions-in-interval': 'All the solutions in the interval',\n    'factors-defined': 'Good choice of factors', 'part-derivatives': 'Correct differentiation', 'rule-statement': 'Correct statement of the rule', 'rule-expansion': 'Correct differentiation', 'substitution-into-derivative': 'Correct substitution'\n  };"
s = s.replace(old, new, 1)
open(p, 'w').write(s)
