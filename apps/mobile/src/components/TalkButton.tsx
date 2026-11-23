import { t } from '@/i18n';
import { colors } from '@/theme';

import { BigButton } from './BigButton';

type TalkButtonProps = { onPress: () => void };

export function TalkButton({ onPress }: TalkButtonProps) {
  return (
    <BigButton
      label={t('home.talk')}
      hint={t('home.talkHint')}
      color={colors.talk}
      pressedColor={colors.talkPressed}
      size={200}
      onPress={onPress}
    />
  );
}
