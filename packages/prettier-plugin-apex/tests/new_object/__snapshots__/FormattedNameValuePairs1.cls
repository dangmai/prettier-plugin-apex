public class NameValuePairs {
  void issues() {
    // issue #319
    Contact newContact = new Contact(
      FirstName = 'test',
      LastName = 'contact',
      AccountId = [SELECT Id FROM Account LIMIT 1].Id
    );
    // issue #319 (query breaks, property chain stays attached)
    Contact newContact = new Contact(
      FirstName = 'test',
      LastName = 'contact',
      AccountId = [
        SELECT Id, Another__r.Yet__r.Account.Id
        FROM Contact
        WHERE Name = 'Some Long Name'
        LIMIT 1
      ].Another__r.Yet__r.Account.Id
    );
    // issue #319 (outside a constructor)
    Id accountId = [
      SELECT Id
      FROM Account
      WHERE Name = 'Some Fairly Long Account Name'
      LIMIT 1
    ].Id;

    // issue #1342 (case 1)
    REP_obj_casosProductos__c nuevoCasoProducto = new REP_obj_casosProductos__c(
      /*Name = ESDIM_cls_metodosComunes.TEST,*/ REP_fld_product__c = equiposMaestro[
        i
      ].Id,
      REP_fld_caso__c = lstCase[i].Id
    );
    insert nuevoCasoProducto;
  }

  void shortKeys() {
    // apex-specific (short keys, all fit)
    Account acc = new Account(Id = accountId, Name = 'Acme');
    // apex-specific (short key, long string value)
    Account acc = new Account(
      Id = accountId,
      Name = 'A very long account name that is going to push this well past the limit'
    );
    // apex-specific (short key, long call chain value)
    Account acc = new Account(
      Name = accountNameProvider.getNameFor(recordTypeId).trim().toUpperCase()
    );
    // apex-specific (short key, long binary value)
    Account acc = new Account(
      Name = firstNamePrefixValue +
        ' ' +
        middleNameValue +
        ' ' +
        lastNameSuffixValue
    );
    // apex-specific (short key, SOQL value)
    Contact c = new Contact(
      Id = [
        SELECT Id
        FROM Contact
        WHERE Email = 'someone@example.com'
        LIMIT 1
      ].Id
    );
  }

  void longKeys() {
    // apex-specific (long key, long string value)
    Account acc = new Account(
      Name = 'Short',
      Description = 'A very long description string that definitely does not fit on a single line'
    );
    // apex-specific (long key, short call chain value)
    Opportunity opp = new Opportunity(
      Very_Long_Custom_Field_Name_For_Testing__c = someService.getDefaultValue(),
      StageName = 'Prospecting'
    );
    // apex-specific (long key, binary value)
    Opportunity opp = new Opportunity(
      Amount = basePrice * quantity + shippingCost - discountAmount + taxAmount,
      CloseDate = Date.today()
    );
    // apex-specific (long key, identifier value)
    Opportunity opp = new Opportunity(
      Extremely_Long_Custom_Field_Name_That_Goes_On_And_On__c = anotherVeryLongVariableName
    );
    // apex-specific (long key, SOQL value that fits)
    Case c = new Case(
      Very_Long_Custom_Lookup_Field_Name__c = [
        SELECT Id
        FROM Account
        LIMIT 1
      ].Id,
      Subject = 'Test'
    );
    // apex-specific (long key, SOQL value that breaks)
    Contact c = new Contact(
      AccountId = [
        SELECT Id
        FROM Account
        WHERE Name = 'Some Fairly Long Account Name That Breaks'
        LIMIT 1
      ].Id,
      LastName = 'Smith'
    );
    // apex-specific (long key, string value too long for its own line)
    Case c = new Case(
      Very_Long_Custom_Text_Field_Name__c = 'A very long string value that cannot fit on a single line even after breaking'
    );
  }
}
