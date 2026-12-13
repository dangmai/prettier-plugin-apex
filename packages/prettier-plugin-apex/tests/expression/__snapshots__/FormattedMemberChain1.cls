public class MemberChain {
  void chains() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/break-multiple.js (C1 short chain)
    object.foo().bar().baz();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-3621.js (C1 short chain in declaration)
    List<Object> apiCurrencies = api().currencies().all();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-3621.js (C1 chain as call argument)
    expect(cells.at(1).render().text()).toBe('link text1');

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/fluent-configuration.js (C2 fluent chain fits)
    domain.concept('Page').val('title', 'string').vals('widgets', 'Widget');
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/fluent-configuration.js (C2 fluent chain breaks)
    domain
      .concept('Widget')
      .val('title', 'string')
      .val('color', 'Color')
      .val('foo', 'Foo')
      .val('bar', 'Bar');
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/fluent-configuration.js (C2 fluent chain with identifier args)
    domain.concept(CONCEPT_NAME).val('title').vals();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-3594.js (C3 new head with 2 calls)
    Column column = new Column(null, conn).table(data.table).json(data.column);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/square_0.js (C4 [0] after call)
    String version = someLongString
      .split('jest version =')
      .pop()
      .split(EOL)[0]
      .trim();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/square_0.js (C4 call head with [0])
    Integer component = find('.org-lclp-edit-copy-url-banner__link')[0]
      .getAttribute('href')
      .indexOf(this.landingPageLink);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/bracket_0-1.js (C5 member access then chain)
    Object thingamabobMetaAlias =
      path.scope.getProgramParent().path.get('body')[0].node;

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/this.js (C6 this head)
    List<Object> sel = this.connections.concat(
      this.activities.concat(this.operators)
    ).filter(isSelected);

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/complex-args.js (C7 chain as only argument)
    client.execute(
      Post.selectAll().filter(Post.id.eq(42)).filter(Post.published.eq(true))
    );

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/conditional.js (C8 short ternary head)
    (a ? b : c).d().e().f();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/conditional.js (C8 ternary head, one call)
    (valid
      ? helper.responseBody(this.currentUser)
      : helper.responseBody(this.defaultUser)
    ).mapAll();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/conditional.js (C8 ternary head, two calls)
    (valid
      ? helper.responseBody(this.currentUser)
      : helper.responseBody(this.defaultUser)
    )
      .mapAll()
      .filter();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/conditional.js (C9 ternary in computed index)
    object[
      valid
        ? helper.responseBody(this.currentUser)
        : helper.responseBody(defaultUser)
    ].mapAll();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/18171.js (C10 safe navigation in call argument)
    callExprssion(
      instance.capabilities.get(TerminalCapability?.PromptTypeDetection)
        ?.promptType
    );
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/18171.js (C10 safe navigation in new argument)
    new NewExpression(
      instance.capabilities.get(TerminalCapability?.PromptTypeDetection)
        ?.promptType
    );

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-18523.js (C11 comment after identifier head)
    a //
      .bla();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-18523.js (C11 comment after this head)
    this.bla(); //

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/member-expression/expand.js (C12 capitalized member merges)
    window.FooClient.setVars(new Map<String, Object>{
      'locale' => getFooLocale(page),
      'authorizationToken' => data.token
    }).initVerify('foo_container');
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/member-expression/expand.js (C12 lowercase member does not merge)
    window.FooClient.something.setVars(new Map<String, Object>{
      'locale' => getFooLocale(page),
      'authorizationToken' => data.token
    }).initVerify('foo_container');

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/issue-11298.js (C13 >2 calls with non-simple argument)
    foo(a + 1)
      .bar()
      .baz();
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/13018.js (C13 >2 calls with simple unary argument)
    foo(-a).bar().leet();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/d3.js (C14 short head merges in expression statement)
    d3.select('body')
      .append('circle')
      .at(widthThirtyFillColorF0f)
      .st(fontWeightSixHundred);
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/method-chain/d3.js (C14 member head does not merge)
    not.d3.select('body')
      .append('circle')
      .at(widthThirtyFillColorF0f)
      .st(fontWeightSixHundred);

    // issue #435
    new Flow.Interview.Termination_Handle_Legal_Comments_and_Chatter_Posts(
      new Map<String, Object>{
        'varCaseId' => currCase.Id,
        'varAccountId' => currCase.AccountId,
        'varType' => chatterType
      }
    ).start();

    // issue #1762
    ACCT_IndividualAccounts_TDTM.defaultRecTypeId =
      UTIL_Describe_API.getAdminAccRecTypeID();
  }

  void commentsInChains() {
    // apex-specific (comment after a query that heads a chain)
    Integer t = [SELECT Id FROM Account] /* q */
      .size() + 1;
    Integer t = [
      SELECT Id, Name, Phone, Industry
      FROM Account
      WHERE Name LIKE 'Acme%'
    ] /* q */
      .size() + 1;
    // apex-specific (line comment after a literal index)
    x = a[0] // t
      .b();
  }
}
