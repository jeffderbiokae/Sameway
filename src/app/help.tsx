import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Card } from '@/components/card';
import { TextButton } from '@/components/buttons';
import { Field } from '@/components/field';
import { Body, Heading, Muted, Subheading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { searchFaq } from '@/lib/faq';
import { SITE_URL } from '@/lib/links';

// Help: questions and answers, searchable, and how to reach the team.
export default function HelpScreen() {
  const [query, setQuery] = useState('');
  const found = searchFaq(query);
  const version = Constants.expoConfig?.version;

  return (
    <Screen>
      <Heading>Help</Heading>
      <Field
        label="Search"
        value={query}
        onChangeText={setQuery}
        placeholder="For example: cancel, pay, parent"
      />
      {found.length === 0 ? <Muted>No answer found. Try another word.</Muted> : null}
      {found.map((item) => (
        <Card key={item.question}>
          <Subheading>{item.question}</Subheading>
          <Body>{item.answer}</Body>
        </Card>
      ))}
      <Subheading>Still need help?</Subheading>
      <TextButton label="Safety and emergency numbers" onPress={() => router.push('/safety')} />
      <TextButton label="Contact the SameWay team" onPress={() => Linking.openURL(SITE_URL)} />
      {version ? <Muted>{`SameWay version ${version}`}</Muted> : null}
    </Screen>
  );
}
