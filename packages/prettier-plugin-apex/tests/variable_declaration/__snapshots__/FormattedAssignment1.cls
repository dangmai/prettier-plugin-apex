public class Assignment {
  // apex-specific (field, multiple declarators with initializers)
  private static String alphaField = 'alpha',
    betaField = 'beta';
  // apex-specific (field, multiple declarators without initializers)
  private Integer gammaField, deltaField, epsilonField;

  void layouts() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2482-1.js (A1 fluid identifier RHS)
    aParticularlyLongAndObnoxiousNameForIllustrativePurposes =
      anotherVeryLongNameForIllustrativePurposes;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2482-1.js (A2 member on string literal)
    aParticularlyLongAndObnoxiousNameForIllustrativePurposes =
      'a very long string for illustrative purposes'.length();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2482-1.js (A3 zero-arg call)
    aParticularlyLongAndObnoxiousNameForIllustrativePurposes =
      anotherVeryLongNameForIllustrativePurposes();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2482-1.js (A4 binary RHS)
    aParticularlyLongAndObnoxiousNameForIllustrativePurposes =
      anotherVeryLongNameForIllustrativePurposes + 1;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-1966.js (A5 this.a.b.method())
    Object aVeryLongNameThatGoesOnAndOn =
      this.someOtherObject.someOtherNestedObject.someLongFunctionName();
    this.someObject.someOtherNestedObject =
      this.someOtherObject.whyNotNestAnotherOne.someLongFunctionName();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-1966.js (A6 two-segment chain)
    this.isaverylongmethodexpression.withmultiplelevels =
      this.isanotherverylongexpression.thatisalsoassigned = 0;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-17437.js (A6 two-segment chain)
    didScheduleRenderPhaseUpdateDuringThisPassFoo =
      didScheduleRenderPhaseUpdate = true;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/chain.js (A7 long chain)
    bifornCringerMoshedPerplexSawder =
      askTrovenaBeenaDependsRowans =
      glimseGlyphsHazardNoopsTieTie =
      x =
      averredBathersBoxroomBuggyNurl =
      anodyneCondosMal(sdsadsa, dasdas, asd(sdf)).ateOverateRetinol =
      annularCooeedSplicesWalksWayWay =
        kochabCooieGameOnOboleUnweave + kochabCooieGameOnOboleUnweave;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/chain.js (A7 short chain)
    a = b = c;
    // apex-specific (short 3-segment chain)
    a = b = c = d;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-3819.js (A8 chain with long tail)
    this.dummy.type1.dummyPropertyFunction =
      this.dummy.type2.dummyPropertyFunction =
      this.dummy.type3.dummyPropertyFunction =
      this.dummy.type4.dummyPropertyFunction =
      this.dummy.type5.dummyPropertyFunction =
      this.dummy.type6.dummyPropertyFunction =
      this.dummy.type7.dummyPropertyFunction =
      this.dummy.type8.dummyPropertyFunction =
        'dummy';

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-1419.js (A9 ternary RHS, non-binary test)
    someReallyLongThingStoredInAMapWithAReallyBigName[pageletID] =
      someVariableThatWeAreCheckingForFalsiness
        ? Date.now() - someVariableThatWeAreCheckingForFalsiness
        : 0;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2482-2.js (A10 ternary RHS, binary test)
    Double median =
      dates.size() > 2
        ? dates[half].getTime()
        : (dates[half - 1].getTime() + dates[half].getTime()) / 2.0;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-7961.js (A11 member chain without calls)
    something.veeeeeery.looooooooooooooooooooooooooong =
      some.other.rather.long.chain;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-7961.js (A11 member chain ending in zero-arg call)
    something.veeeeeery.looooooooooooooooooooooooooong =
      some.other.rather.long.chain.functionCall();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-10218.js (A12 long property chain)
    Id id1 =
      data.createTestMessageWithAReallyLongName.someVeryLongProperty.thisIsAlsoALongProperty.recordId;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-4094.js (A13 call with non-short argument)
    if (something) {
      Integer otherBrandsWithThisAdjacencyCount123 = Object.values(
        edge.to.edges
      ).length;
    }

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/lone-arg.js (A14 lone argument with comment)
    if (true) {
      node.id = this.flowParseTypeAnnotatableIdentifier(
        /*allowPrimitiveOverride*/ true
      );
    }

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/unary.js (A15 unary-wrapped RHS)
    Boolean loooooooooooooooooooooooooong3 =
      !looooooooooooooong.looooooooooooooong.loooooong;
    Boolean loooooooooooooooooooooooooong4 =
      !'looooooooooooooooooooooooooooooooooooooooooog';
    Boolean loooooooooooooooooooooooooong7 =
      !!looooooooooooooong.looooooooooooooong.loooooong;
    // apex-specific (A15 negated member chain)
    Integer loooooooooooooooooooooooooong8 =
      -looooooooooooooong.looooooooooooooong.loooooong;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/issue-2184.js (A16 binary as member object)
    Decimal areaPercentageDiff = (
      topRankedZoneFit.areaPercentageRemaining -
      previousZoneFitNow.areaPercentageRemaining
    ).setScale(2);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/member-expression/expand.js (A17 computed index RHS)
    Object veryVeryVeryVeryVeryVeryVeryLong =
      doc.expandedStates[doc.expandedStates.size() - 1];
    Object small = doc.expandedStates[doc.expandedStates.size() - 1];

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/comments/identifier.js (A18 trailing comment after =)
    Object kochabCooieGameOnOboleUnweave = // ???
      annularCooeedSplicesWalksWayWay;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/comments/identifier.js (A18 trailing comment, binary RHS)
    Integer bifornCringerMoshedPerplexSawder = // !!!
      glimseGlyphsHazardNoopsTieTie +
      averredBathersBoxroomBuggyNurl -
      anodyneCondosMalateOverateRetinol;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/comments/call2.js (A18 trailing comment, call RHS)
    Object kochabCooieGameOnOboleUnweave = // ???
      rhubarbRhubarb(annularCooeedSplicesWalksWayWay);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/comments/string.js (A19 own-line comment before RHS)
    fnString =
      // Comment
      'some' + 'long' + 'string';
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression/comments/number.js (A19 inline block comment)
    fnNumber = /* comment */ 3;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/assignment-expression (A20 never-break-after-operator, derived)
    aParticularlyLongAndObnoxiousNameForIllustrativePurposesAndThenSomeMore12345 = true;
    this.aParticularlyLongAndObnoxiousNameForIllustrativePurposesAndThenSomeMore = 12345;
  }

  void multipleDeclarators() {
    // apex-specific (multiple declarators, all fit)
    String firstName = 'a',
      lastName = 'b';
    // apex-specific (multiple declarators, none initialized)
    Integer i, j, k;
    // apex-specific (multiple declarators, some initialized)
    Integer i = 0,
      j,
      k = 1;
    // apex-specific (multiple declarators, long initializers)
    String veryLongVariableNameNumberOne = 'first value',
      veryLongVariableNameNumberTwo = 'second value';
    // apex-specific (multiple declarators, initializer breaks after =)
    Object aVeryLongNameThatGoesOnAndOn =
      this.someOtherObject.someOtherNestedObject.someLongFunctionName(),
      b = null;
  }

  void chains() {
    // apex-specific (chain in declaration)
    Object x = a = b;
    // apex-specific (long two-segment chain in declaration)
    Object someLongVariableName = someOtherLongVariableName =
      yetAnotherLongVariableName.getValue();
    // apex-specific (long three-segment chain)
    firstVeryLongVariableName =
      secondVeryLongVariableName =
      thirdVeryLongVariableName =
        'value';
  }
}
