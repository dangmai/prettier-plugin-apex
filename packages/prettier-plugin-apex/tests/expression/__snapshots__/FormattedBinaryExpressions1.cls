public class BinaryExpressions {
  void declarations() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B1 fits)
    Integer x = longVariable + longVariable + longVariable;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B1 same precedence chain)
    Integer x1 =
      longVariable +
      longVariable +
      longVariable +
      longVariable -
      longVariable +
      longVariable;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B1 mixed * in + chain)
    Integer x2 =
      longVariable +
      longVariable * longVariable +
      longVariable -
      longVariable +
      longVariable;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B1 mixed * and / in + chain)
    Integer x3 =
      longVariable +
      (longVariable * longVariable * longVariable) / longVariable +
      longVariable;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B2 && chain)
    Boolean x4 =
      longVariable &&
      longVariable &&
      longVariable &&
      longVariable &&
      longVariable &&
      longVariable;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B2 mixed && and ||)
    Boolean x5 =
      (longVariable && longVariable) ||
      (longVariable && longVariable) ||
      (longVariable && longVariable);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B3 single binary, left operand breaks)
    List<String> x8 =
      call(
        firstItemWithAVeryLongNameThatKeepsGoing,
        firstItemWithAVeryLongNameThatKeepsGoing
      ) || new List<String>();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B4 whole RHS fits on next line)
    Boolean x9 =
      longVariable * longint &&
      longVariable >> 0 &&
      longVariable + longVariable;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B4 mixed comparison fits on next line)
    Boolean x10 =
      longVariable > longint && longVariable == 0 + longVariable * longVariable;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B5 ternary with binary test as call argument)
    foo(
      obj.property * new Klass() && obj instanceof Klass && longVariable
        ? number + 5
        : false
    );
  }

  void ifConditions() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/if.js (B7 fits)
    if (this.hasPlugin('dynamicImports') && this.lookahead().type) {
    }
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/if.js (B7 breaks)
    if (
      this.hasPlugin('dynamicImports') &&
      this.lookahead().type == tt.parenLeft
    ) {
    }
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/if.js (B7 single comparison)
    if (
      VeryVeryVeryVeryVeryVeryVeryVeryLong ==
      VeryVeryVeryVeryVeryVeryVeryVeryLong
    ) {
    }

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/chain-expression.js (B8 own-line comment between operands)
    if (
      true &&
      // This is a really complicated part of the condition, so we need a big ol'
      // comment here to explain it.
      flibble.blibble.blobble?.bloo
    ) {
      doThings();
    }

    // issue #2366
    if (
      alpha.getValue() &&
      (beta.getValue() || gamma.getValue() || delta.getValue())
    ) {
      doThings();
    }
  }

  Object returns() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/return.js (B9 return of a binary)
    return (
      this.hasPlugin('dynamicImports') &&
      this.lookahead().type == tt.parenLeft.right
    );
  }

  Object returnTernaries() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/return.js (B10 return ternary, binary test)
    return this.hasPlugin('dynamicImports') &&
      this.lookahead().type == tt.parenLeft.right
      ? true
      : false;
  }

  Object returnTernaries2() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/return.js (B10 return ternary, comparison test)
    return this.calculate().compute().first.numberOfThings >
      this.calculate().compute().last.numberOfThings
      ? true
      : false;
  }

  Object returnNested() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/return-statement/binaryish.js (B11 nested || inside && chain)
    return (
      property.isIdentifier() &&
      FUNCTIONS[property.node.name] &&
      (object.isIdentifier(JEST_GLOBAL) ||
        (callee.isMemberExpression() && shouldHoistExpression(object))) &&
      FUNCTIONS.get(property.node.name).call(expr.get('arguments'))
    );
  }

  Object returnCalls() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/return-statement/binaryish.js (B12 calls with ternary argument)
    return (
      chalk.bold(
        'No tests found related to files changed since last commit.\n'
      ) +
      chalk.dim(
        patternInfo.watch
          ? 'Press `a` to run all tests, or run Jest with `--watchAll`.'
          : 'Run Jest without `-o` to run all tests.'
      )
    );
  }

  Object returnUnary() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/return-statement/binaryish.js (B13 unary operands)
    return (
      !filePath.contains(coverageDirectory) &&
      !filePath.endsWith('.' + SNAPSHOT_EXTENSION)
    );
  }

  void misc() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/short-right.js (B14 call breaks, short right)
    foooooooooooooooooooooooooooooooooooooooooooooooooooooooooo(
      aaaaaaaaaaaaaaaaaaa
    ) + a;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/short-right.js (B14 in declaration)
    Integer r =
      foooooooooooooooooooooooooooooooooooooooooooooooooooooooooo(
        aaaaaaaaaaaaaaaaaaa
      ) + a;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/short-right.js (B14 comparison fits on next line)
    Boolean isPartOfPackageJSON =
      dependenciesArray.indexOf(dependencyWithOutRelativePath.split('/')[0]) !=
      -1;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/unary.js (B15 negated parenthesized binary)
    Boolean anyTestFailures = !(
      aggregatedResults.numFailedTests == 0 &&
      aggregatedResults.numRuntimeErrorTestSuites == 0
    );

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/comment.js (B16 binary in call args)
    Integer a = x(
      abifornCringerMoshedPerplexSawder +
        kochabCooieGameOnOboleUnweave + // f
        glimseGlyphsHazardNoopsTieTie +
        bifornCringerMoshedPerplexSawder
    );

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/comment.js (B17 leading comment inside binary chain)
    a =
      // Comment 1
      ((Math.random() * (yRange * (1 - minVerticalFraction))) +
        (minVerticalFraction * yRange)) -
      offset;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/member-expression/logical.js (B18 short binary as member object)
    x = (veryLongVeryLongVeryLong || e).prop;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/member-expression/logical.js (B18 long binary as member object)
    x = (
      veryLongVeryLongVeryLong ||
      anotherVeryLongVeryLongVeryLong ||
      veryVeryVeryLongError
    ).prop;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/logical-expression/issue-7024.js (B19 redundant parens across ||)
    Boolean radioSelectedAttr =
      (isAnyValueSelected &&
        node.getAttribute(radioAttr.toLowerCase()) == radioValue) ||
      ((!isAnyValueSelected && values[a].isDefault == true) || a == 0);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/logical-expression/logical-expression-operators.js (B20 parens normalization)
    r = (foo && bar) || baz;
    r = foo || (bar && baz);
    r = foo && (bar && baz);
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/equality.js (B20 nested equality)
    r = (x == y) == z;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/math.js (B20 bitwise and shift mixes)
    r = x | (y & z);
    r = x & (y >> z);
    r = (x << y) | z;
    r = (x << y) >> z;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/math.js (B20 mixed * and /, stands in for * %)
    r = (x * y) / z;
    r = x + y / z;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-math/parens.js (B22 math paren cleanup)
    Integer res = size < SIZE ? 0 : (((size - 1) >>> SHIFT) << SHIFT);
    sign = 1 - (2 * (b[3] >> 7));
    Decimal d = ((2 / 3) * 10) / 2 + 2;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-math/parens.js (B22 long arithmetic RHS)
    Decimal rotateX =
      ((RANGE / rect.height) * refY - RANGE / 2) *
      getXMultiplication(rect.width);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/in_instanceof.js (B23 negated instanceof)
    b = !(foo instanceof Bar);

    // issue #1740
    b > 1 && c > 1;
    // issue #1740 (as an assignment)
    Boolean result = b > 1 && c > 1;
  }
}
