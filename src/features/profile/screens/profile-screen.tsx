import React, { useMemo, useState, useRef, useEffect } from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Animated,
  LayoutAnimation,
  Platform,
  UIManager,
  Image,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { NO_SUGGESTIONS_INPUT_PROPS, Text, TextInput } from '@/shared/components/ui/capped-text';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useUser } from '@/features/auth/context/user-context';
import { useStudentResults, totalsFor } from '@/features/results/context/student-results-context';
import { ceilingsFor } from '@/features/results/lib/quiz-sizes';
import { useClassContent } from '@/features/learning/context/class-content-context';
import { useLanguage } from '@/shared/i18n/language-context';
import { errorMessage } from '@/shared/api';
import { useRouter } from 'expo-router';
import { Screen, ScreenHeader, Card, Button, Pill, ProgressBar, Icon, type IconName, H3, BodyStrong, Body, Label, Caption } from '@/shared/components/ui';
import { tokens, categoryColor } from '@/shared/theme/tokens';
import { typeScale } from '@/shared/theme/typography';
import {
  MAX_FULL_NAME,
  MAX_SECTION,
  filterGradeInput,
  filterNameInput,
  filterSectionInput,
  identityChanges,
  identityError,
  isFullName,
  isGradeLevel,
  isSection,
} from '@/shared/lib/profile-fields';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const AVATAR_SIZE = 96;
const AVATAR_OPTION_SIZE = 66;

// Token-sourced replacement for the old hex accent list — same five-colour
// rotation, cycled by field index exactly as before.
const ACCENTS = [
  tokens.color.primary,
  tokens.color.points,
  tokens.color.success,
  tokens.color.red,
  tokens.color.navJigsaw,
];

// The six content categories, matched to `categoryColor` and to
// `src/shared/content/category-meta.ts`. Points per category are derived
// entirely from `results`, which the screen already reads via `useStudentResults`.
const CATEGORY_KEYS = ['history', 'culture', 'geography', 'festival', 'national', 'heroes'] as const;
const CATEGORY_LABEL_KEY = {
  history: 'catHistory',
  culture: 'catCulture',
  geography: 'catGeography',
  festival: 'catFestival',
  national: 'catNational',
  heroes: 'catHeroes',
} as const;

const STUDENT_AVATAR_OPTIONS = [
  { key: 'boy', emoji: '👦' },
  { key: 'girl', emoji: '👧' },
];
const TEACHER_AVATAR_OPTIONS = [
  { key: 'boy', emoji: '👨‍🏫' },
  { key: 'girl', emoji: '👩‍🏫' },
];

type FieldDef = {
  key: string;
  label: string;
  icon: IconName;
  value: string;
  draft: string;
  onChangeText: (v: string) => void;
  keyboardType?: 'default' | 'numeric' | 'email-address';
  maxLength?: number;
  /**
   * Username, email, LRN or teacher ID. Editable since Correction 1 (F9), but
   * saved through `PATCH /users/me/identity` and confirmed with the current
   * password, so the row says so while editing.
   */
  identity?: boolean;
};

export default function ProfileScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const {
    uid,
    role,
    name,
    grade,
    section,
    avatar,
    photoUri,
    lrn,
    age,
    email,
    username,
    teacherId,
    depedGmail,
    updateProfile,
    updateIdentity,
    uploadPhoto,
    requestPasswordReset,
    logout,
  } = useUser();
  const { results } = useStudentResults();
  // Custom quiz questions in the class's pack raise a category's ceiling.
  const { quizSizes } = useClassContent();
  const isTeacher = role === 'teacher' || role === 'admin';
  const AVATAR_OPTIONS = isTeacher ? TEACHER_AVATAR_OPTIONS : STUDENT_AVATAR_OPTIONS;

  const [editing, setEditing] = useState(false);
  const [avatarModalVisible, setAvatarModalVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [draftName, setDraftName] = useState(name);
  const [draftAge, setDraftAge] = useState(age);
  const [draftGrade, setDraftGrade] = useState(grade);
  const [draftSection, setDraftSection] = useState(section);
  const [draftUsername, setDraftUsername] = useState(username);
  const [draftEmail, setDraftEmail] = useState(email);
  const [draftLrn, setDraftLrn] = useState(lrn);
  const [draftTeacherId, setDraftTeacherId] = useState(teacherId);
  const [currentPassword, setCurrentPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 450, useNativeDriver: true }).start();
  }, [fadeAnim]);

  const myResults = useMemo(
    () => (isTeacher ? [] : results.filter((r) => r.uid === uid)),
    [results, uid, isTeacher]
  );
  // Passed activities, as the leaderboard and Full Record count them (Correction 1, F1).
  const { totalPoints, completed } = totalsFor(myResults);
  const lastResult = useMemo(
    () => [...myResults].sort((a, b) => b.timestamp - a.timestamp)[0] || null,
    [myResults]
  );

  // Per-category totals for the progress card, built from the same
  // `myResults` the stat cards already use — no new context call.
  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const key of CATEGORY_KEYS) {
      map.set(key, totalsFor(myResults.filter((r) => r.category === key)).totalPoints);
    }
    return map;
  }, [myResults]);

  const classLabel = `${isTeacher ? t('handleGrade') : t('grade')} ${grade || '—'} · ${section || '—'}`;

  const expand = () => LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

  const startEditing = () => {
    setDraftName(name);
    setDraftAge(age);
    setDraftGrade(grade);
    setDraftSection(section);
    setDraftUsername(username);
    setDraftEmail(isTeacher ? depedGmail || email : email);
    setDraftLrn(lrn);
    setDraftTeacherId(teacherId);
    setCurrentPassword('');
    setShowPassword(false);
    expand();
    setEditing(true);
  };

  const cancelEditing = () => {
    expand();
    setEditing(false);
  };

  // What the user changed among username, email, LRN and teacher ID; a
  // non-empty result asks for the current password before Save.
  const pendingIdentity = identityChanges(
    { username, email: isTeacher ? depedGmail || email : email, lrn, teacherId },
    { username: draftUsername, email: draftEmail, lrn: draftLrn, teacherId: draftTeacherId },
    isTeacher,
  );
  const identityChanged = Object.keys(pendingIdentity).length > 0;

  // PATCH /users/me/identity for username, email, LRN and teacher ID, then
  // PATCH /users/me for the rest. Identity goes first: it is the one that can
  // be refused (a wrong password, a username someone holds), and nothing else
  // is saved if it is.
  const saveProfile = async () => {
    const requiredValues = isTeacher
      ? [draftName, draftGrade, draftSection]
      : [draftName, draftAge, draftGrade, draftSection];

    if (requiredValues.some((v) => !v.trim())) {
      Alert.alert(t('requiredFieldTitle'), t('requiredFieldMsg'));
      return;
    }
    if (!isFullName(draftName)) {
      Alert.alert(t('requiredFieldTitle'), t('invalidFullNameMsg'));
      return;
    }
    if (!isGradeLevel(draftGrade)) {
      Alert.alert(t('requiredFieldTitle'), t('invalidGradeMsg'));
      return;
    }
    if (!isSection(draftSection)) {
      Alert.alert(t('requiredFieldTitle'), t('invalidSectionMsg'));
      return;
    }
    const identityProblem = identityError(pendingIdentity, isTeacher);
    if (identityProblem) {
      Alert.alert(t('requiredFieldTitle'), t(identityProblem));
      return;
    }
    if (identityChanged && !currentPassword) {
      Alert.alert(t('requiredFieldTitle'), t('currentPasswordRequiredMsg'));
      return;
    }

    setSaving(true);
    try {
      if (identityChanged) await updateIdentity({ currentPassword, ...pendingIdentity });
      await updateProfile({
        name: draftName.trim(),
        grade: draftGrade.trim(),
        section: draftSection.trim(),
        ...(isTeacher ? {} : { age: draftAge.trim() }),
      });
      expand();
      setEditing(false);
      setCurrentPassword('');
      setShowPassword(false);
      Alert.alert(
        t('profileUpdatedTitle'),
        pendingIdentity.username ? t('usernameChangedMsg', { username: pendingIdentity.username }) : t('profileUpdatedMsg'),
      );
    } catch (err) {
      Alert.alert(t('requiredFieldTitle'), errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /**
   * There is no "change password" endpoint by design: the API never sees a
   * password. Recovery goes through Firebase's reset email, the same route the
   * Forgot Password screen uses.
   */
  const handleChangePassword = () => {
    const target = isTeacher ? depedGmail || email : email;
    Alert.alert(t('changePasswordBtn'), t('passwordResetPrompt', { email: target || '—' }), [
      { text: t('cancelBtn'), style: 'cancel' },
      {
        text: t('sendOtpBtn'),
        onPress: async () => {
          try {
            await requestPasswordReset(target);
            Alert.alert(t('step5Title'), t('resetSuccessMsg'));
          } catch (err) {
            Alert.alert(t('changePasswordBtn'), errorMessage(err));
          }
        },
      },
    ]);
  };

  const handleLogout = () => {
    Alert.alert(t('logOutConfirmTitle'), t('logOutConfirmMsg'), [
      { text: t('cancelBtn'), style: 'cancel' },
      {
        text: t('logOutBtn'),
        style: 'destructive',
        // POST /auth/logout revokes every refresh token for the account, so the
        // session is dead server-side too, not just wiped off this device.
        onPress: async () => {
          await logout();
          // Equivalent of the old navigation.reset() — wipe the history so
          // "back" can't walk the user straight back into the logged-in app.
          if (router.canDismiss()) router.dismissAll();
          router.replace('/login');
        },
      },
    ]);
  };

  // The file goes to Cloud Storage via a signed URL, and the profile stores the
  // resulting public URL — so the photo follows the account to a new device
  // instead of being a file:// path that only this phone can resolve.
  const pickPhotoFromLibrary = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(t('photoPermissionTitle'), t('photoPermissionMsg'));
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    const asset = picked.assets?.[0];
    if (picked.canceled || !asset?.uri) return;

    setUploading(true);
    try {
      await uploadPhoto(asset.uri, asset.mimeType ?? undefined);
      setAvatarModalVisible(false);
    } catch (err) {
      Alert.alert(t('photoPermissionTitle'), errorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const chooseAvatar = async (emoji: string) => {
    try {
      await updateProfile({ avatar: emoji, photoUri: '' });
      setAvatarModalVisible(false);
    } catch (err) {
      Alert.alert(t('profilePhotoTitle'), errorMessage(err));
    }
  };

  const removePhoto = async () => {
    try {
      await updateProfile({ photoUri: '' });
      setAvatarModalVisible(false);
    } catch (err) {
      Alert.alert(t('profilePhotoTitle'), errorMessage(err));
    }
  };

  const handleAvatarPress = () => setAvatarModalVisible(true);

  const fields: FieldDef[] = isTeacher
    ? [
        { key: 'fullName', label: t('fullName'), icon: 'user', value: name, draft: draftName, onChangeText: (text: string) => setDraftName(filterNameInput(text)) },
        { key: 'teacherId', label: t('teacherId'), icon: 'bookmark', value: teacherId, draft: draftTeacherId, onChangeText: (text: string) => setDraftTeacherId(text.replace(/\D/g, '')), keyboardType: 'numeric', maxLength: 7, identity: true },
        {
          key: 'gradeSection',
          label: t('gradeSectionLabel'),
          icon: 'book',
          value: grade || section ? `${t('handleGrade')} ${grade || '—'} · ${section || '—'}` : '—',
          draft: draftGrade,
          onChangeText: setDraftGrade,
        },
        // `email` is the same column server-side — falling back to it keeps the
        // row populated for any staff role, not just `teacher`.
        { key: 'depedGmail', label: t('depedGmail'), icon: 'flag', value: depedGmail || email, draft: draftEmail, onChangeText: setDraftEmail, keyboardType: 'email-address', identity: true },
        { key: 'username', label: t('username'), icon: 'user', value: username, draft: draftUsername, onChangeText: setDraftUsername, maxLength: 30, identity: true },
      ]
    : [
        { key: 'fullName', label: t('fullName'), icon: 'user', value: name, draft: draftName, onChangeText: (text: string) => setDraftName(filterNameInput(text)) },
        { key: 'lrn', label: t('lrn'), icon: 'bookmark', value: lrn, draft: draftLrn, onChangeText: (text: string) => setDraftLrn(text.replace(/\D/g, '')), keyboardType: 'numeric', maxLength: 12, identity: true },
        { key: 'age', label: t('age'), icon: 'clock', value: age, draft: draftAge, onChangeText: setDraftAge, keyboardType: 'numeric' },
        {
          key: 'gradeSection',
          label: t('gradeSectionLabel'),
          icon: 'book',
          value: grade || section ? `${t('grade')} ${grade || '—'}, ${section || '—'}` : '—',
          draft: draftGrade,
          onChangeText: setDraftGrade,
        },
        { key: 'email', label: t('email'), icon: 'flag', value: email, draft: draftEmail, onChangeText: setDraftEmail, keyboardType: 'email-address', identity: true },
        { key: 'username', label: t('username'), icon: 'user', value: username, draft: draftUsername, onChangeText: setDraftUsername, maxLength: 30, identity: true },
      ];

  const settingsItems: { key: string; label: string; icon: IconName; color: string; onPress: () => void }[] = [
    { key: 'update', label: t('updateProfileInfoBtn'), icon: 'user', color: tokens.color.points, onPress: startEditing },
    { key: 'password', label: t('changePasswordBtn'), icon: 'key', color: tokens.color.success, onPress: handleChangePassword },
    { key: 'settings', label: t('settingsBtn'), icon: 'grid', color: tokens.color.navJigsaw, onPress: () => router.navigate('/settings') },
    { key: 'logout', label: t('logOutBtn'), icon: 'logout', color: tokens.color.red, onPress: handleLogout },
  ];

  return (
    <Screen>
      <ScreenHeader
        title={name}
        subtitle={isTeacher ? t('adminProfileTitle') : t('studentProfileTitle')}
        color={tokens.color.primary}
        onBack={() => router.back()}
        right={
          <View style={styles.avatarWrap}>
            <TouchableOpacity activeOpacity={0.8} onPress={handleAvatarPress} style={styles.avatarCircle}>
              {photoUri ? (
                <Image source={{ uri: photoUri }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarEmoji}>{avatar}</Text>
              )}
            </TouchableOpacity>
            <View style={[styles.roleBadge, { borderColor: isTeacher ? tokens.color.points : tokens.color.primary }]}>
              <Icon name={isTeacher ? 'book' : 'user'} size={14} color={isTeacher ? tokens.color.points : tokens.color.primary} />
            </View>
            <TouchableOpacity style={styles.cameraBadge} onPress={handleAvatarPress}>
              <Ionicons name="camera" size={16} color={tokens.color.onDark} />
            </TouchableOpacity>
          </View>
        }
      >
        <View style={styles.headerPills}>
          <Pill label={classLabel} icon="book" tone="translucent" />
        </View>
      </ScreenHeader>

      <Animated.ScrollView style={{ opacity: fadeAnim }} contentContainerStyle={styles.body}>
        {!isTeacher && (
          <View style={styles.statsRow}>
            <Card style={styles.statCard}>
              <Icon name="star" size={20} color={tokens.color.points} filled />
              <H3 style={styles.statValue}>{totalPoints}</H3>
              <Label style={styles.statLabel} numberOfLines={1}>{t('totalPointsLabel')}</Label>
            </Card>
            <Card style={styles.statCard}>
              <Icon name="check" size={20} color={tokens.color.success} />
              <H3 style={styles.statValue}>{completed}</H3>
              <Label style={styles.statLabel} numberOfLines={1}>{t('completed')}</Label>
            </Card>
            <Card style={styles.statCard}>
              <Icon name="medal" size={20} color={tokens.color.primary} />
              {lastResult ? (
                <>
                  <H3 style={styles.statValue}>{lastResult.points}</H3>
                  <Label style={styles.statLabel} numberOfLines={1}>{t('lastPointsLabel')}</Label>
                </>
              ) : (
                <Caption style={styles.statEmpty}>{t('noActivityYet')}</Caption>
              )}
            </Card>
          </View>
        )}

        {!isTeacher && (
          <Card style={styles.progressCard}>
            <Label style={styles.progressTitle}>{t('performanceProgression').toUpperCase()}</Label>
            <View style={styles.progressList}>
              {CATEGORY_KEYS.map((key) => (
                <View key={key} style={styles.progressRow}>
                  <View style={styles.progressRowHead}>
                    <Body numberOfLines={1} style={styles.progressLabel}>{t(CATEGORY_LABEL_KEY[key])}</Body>
                    <Caption>{categoryTotals.get(key) || 0} {t('ptsSuffix')}</Caption>
                  </View>
                  <ProgressBar
                    value={(categoryTotals.get(key) || 0) / ceilingsFor(quizSizes, key).maxPoints}
                    color={categoryColor(key).base}
                  />
                </View>
              ))}
            </View>
          </Card>
        )}

        <Card style={styles.fieldsCard}>
          {fields.map((f, i) => {
            const accent = ACCENTS[i % ACCENTS.length];
            const isGradeSection = f.key === 'gradeSection';

            return (
              <View key={f.key} style={styles.cardRow}>
                <View style={[styles.cardIconWrap, { backgroundColor: accent }]}>
                  <Icon name={f.icon} size={18} color={tokens.color.onDark} />
                </View>

                <View style={styles.cardBody}>
                  <Label style={styles.cardLabel}>{f.label}</Label>

                  {!editing ? (
                    <BodyStrong numberOfLines={1}>{f.value || '—'}</BodyStrong>
                  ) : isGradeSection ? (
                    <View style={styles.inlineRow}>
                      <TextInput
                        style={[styles.cardInput, styles.inlineInput]}
                        value={draftGrade}
                        onChangeText={(text) => setDraftGrade(filterGradeInput(text))}
                        keyboardType="number-pad"
                        maxLength={2}
                        placeholder={t('grade')}
                        placeholderTextColor={tokens.color.inkFaint}
                      />
                      <TextInput
                        style={[styles.cardInput, styles.inlineInput]}
                        value={draftSection}
                        onChangeText={(text) => setDraftSection(filterSectionInput(text))}
                        {...NO_SUGGESTIONS_INPUT_PROPS}
                        maxLength={MAX_SECTION}
                        placeholder={t('section')}
                        placeholderTextColor={tokens.color.inkFaint}
                      />
                    </View>
                  ) : (
                    <>
                      <TextInput
                        style={styles.cardInput}
                        value={f.draft}
                        onChangeText={f.onChangeText}
                        keyboardType={f.keyboardType || 'default'}
                        autoCapitalize={f.identity ? 'none' : 'sentences'}
                        autoCorrect={!f.identity}
                        maxLength={f.key === 'fullName' ? MAX_FULL_NAME : f.maxLength}
                        placeholder={f.label}
                        placeholderTextColor={tokens.color.inkFaint}
                      />
                      {f.identity && (
                        <View style={styles.lockedHint}>
                          <Icon name="lock" size={11} color={tokens.color.inkFaint} />
                          <Caption style={styles.lockedHintText}>{t('identityFieldHint')}</Caption>
                        </View>
                      )}
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </Card>

        {editing && identityChanged && (
          <Card style={styles.passwordCard}>
            <Label style={styles.cardLabel}>{t('currentPasswordLabel')}</Label>
            <View style={styles.passwordRow}>
              <TextInput
                style={[styles.cardInput, styles.passwordInput]}
                value={currentPassword}
                onChangeText={setCurrentPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={t('currentPasswordLabel')}
                placeholderTextColor={tokens.color.inkFaint}
                accessibilityLabel={t('currentPasswordLabel')}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.eyeBtn}
                accessibilityRole="button"
                accessibilityLabel={t(showPassword ? 'hidePasswordBtn' : 'showPasswordBtn')}
              >
                <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={20} color={tokens.color.inkMuted} />
              </TouchableOpacity>
            </View>
            <Caption>{t('currentPasswordHint')}</Caption>
          </Card>
        )}

        {editing && (
          <View style={styles.editActionsRow}>
            <Button label={t('cancelBtn')} variant="secondary" onPress={cancelEditing} disabled={saving} style={styles.editBtn} />
            <Button
              label={t('saveBtn')}
              onPress={saveProfile}
              busy={saving}
              color={tokens.color.success}
              shadowColor={tokens.color.successDark}
              style={styles.editBtn}
            />
          </View>
        )}

        {!editing && (
          <Card style={styles.settingsCard}>
            {settingsItems.map((item, i) => (
              <TouchableOpacity
                key={item.key}
                style={[styles.settingsRow, i !== settingsItems.length - 1 && styles.settingsRowDivider]}
                onPress={item.onPress}
                activeOpacity={0.7}
              >
                <View style={[styles.iconChip, { backgroundColor: item.color }]}>
                  <Icon name={item.icon} size={18} color={tokens.color.onDark} />
                </View>
                <BodyStrong style={styles.settingsLabel} numberOfLines={1}>{item.label}</BodyStrong>
                <Icon name="chevronRight" size={18} color={tokens.color.inkFaint} />
              </TouchableOpacity>
            ))}
          </Card>
        )}
      </Animated.ScrollView>

      <Modal visible={avatarModalVisible} transparent animationType="fade" onRequestClose={() => setAvatarModalVisible(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setAvatarModalVisible(false)}>
          <View style={styles.modalBackdrop} />
          <TouchableOpacity activeOpacity={1} style={styles.modalCard} onPress={() => {}}>
            <H3 style={styles.modalTitle}>{t('profilePhotoTitle')}</H3>

            <TouchableOpacity style={styles.uploadRow} onPress={pickPhotoFromLibrary} disabled={uploading}>
              <View style={[styles.uploadIconWrap, { backgroundColor: tokens.color.primary }]}>
                {uploading ? (
                  <ActivityIndicator color={tokens.color.onDark} size="small" />
                ) : (
                  <Ionicons name="image-outline" size={18} color={tokens.color.onDark} />
                )}
              </View>
              <BodyStrong>{t('uploadFromGalleryBtn')}</BodyStrong>
            </TouchableOpacity>

            <Label style={styles.orLabel}>{t('orChooseAvatarLabel')}</Label>

            <View style={styles.avatarOptionsRow}>
              {AVATAR_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.avatarOption, avatar === opt.emoji && !photoUri && styles.avatarOptionSelected]}
                  onPress={() => chooseAvatar(opt.emoji)}
                >
                  <Text style={styles.avatarOptionEmoji}>{opt.emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {!!photoUri && (
              <TouchableOpacity style={styles.removePhotoRow} onPress={removePhoto}>
                <Ionicons name="trash-outline" size={16} color={tokens.color.red} />
                <BodyStrong style={styles.removePhotoText}>{t('removePhotoBtn')}</BodyStrong>
              </TouchableOpacity>
            )}

            <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setAvatarModalVisible(false)}>
              <BodyStrong style={styles.modalCancelText}>{t('cancelBtn')}</BodyStrong>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: tokens.space.lg, paddingBottom: tokens.space.xxl, gap: tokens.space.lg },

  headerPills: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm, marginTop: tokens.space.md },

  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, position: 'relative' },
  avatarCircle: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.surface,
    borderWidth: 3,
    borderColor: tokens.color.onDarkBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarEmoji: { fontSize: Math.round(AVATAR_SIZE * 0.48) },
  roleBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 30,
    height: 30,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.surface,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: -4,
    left: -4,
    width: tokens.hit.min,
    height: tokens.hit.min,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.primaryDark,
    borderWidth: 2,
    borderColor: tokens.color.onDark,
    alignItems: 'center',
    justifyContent: 'center',
  },

  statsRow: { flexDirection: 'row', gap: tokens.space.sm },
  statCard: { flex: 1, alignItems: 'center', gap: tokens.space.xs, padding: tokens.space.md },
  statValue: { marginTop: tokens.space.xs },
  statLabel: { textAlign: 'center' },
  statEmpty: { textAlign: 'center' },

  progressCard: { gap: tokens.space.md },
  progressTitle: { marginBottom: tokens.space.xs },
  progressList: { gap: tokens.space.md },
  progressRow: { gap: tokens.space.xs },
  progressRowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: tokens.space.sm },
  progressLabel: { flex: 1 },

  fieldsCard: { gap: tokens.space.md },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md },
  cardIconWrap: { width: 36, height: 36, borderRadius: tokens.radius.md, alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1 },
  cardLabel: { marginBottom: 2 },
  lockedHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  passwordCard: { gap: tokens.space.xs },
  passwordRow: { flexDirection: 'row', alignItems: 'center' },
  passwordInput: { flex: 1 },
  eyeBtn: { minWidth: tokens.hit.min, minHeight: tokens.hit.min, alignItems: 'center', justifyContent: 'center' },
  lockedHintText: { fontStyle: 'italic' },
  cardInput: {
    fontFamily: tokens.font.bodyBold,
    fontSize: typeScale.body.fontSize,
    color: tokens.color.ink,
    borderBottomWidth: 1,
    borderBottomColor: tokens.color.border,
    paddingVertical: tokens.space.xs,
  },
  inlineRow: { flexDirection: 'row', gap: tokens.space.sm },
  inlineInput: { flex: 1 },

  editActionsRow: { flexDirection: 'row', gap: tokens.space.md },
  editBtn: { flex: 1 },

  settingsCard: { padding: 0, overflow: 'hidden' },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    minHeight: tokens.hit.min,
    paddingHorizontal: tokens.space.lg,
    paddingVertical: tokens.space.sm,
  },
  settingsRowDivider: { borderBottomWidth: 1, borderBottomColor: tokens.color.divider },
  iconChip: { width: 36, height: 36, borderRadius: tokens.radius.md, alignItems: 'center', justifyContent: 'center' },
  settingsLabel: { flex: 1 },

  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: tokens.space.xl },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: tokens.color.ink, opacity: 0.5 },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: tokens.color.surface,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.xl,
    borderWidth: 2,
    borderColor: tokens.color.border,
  },
  modalTitle: { textAlign: 'center', marginBottom: tokens.space.lg },
  uploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: tokens.hit.min,
    backgroundColor: tokens.color.surfaceSunken,
    borderRadius: tokens.radius.md,
    paddingHorizontal: tokens.space.md,
    gap: tokens.space.md,
  },
  uploadIconWrap: { width: 34, height: 34, borderRadius: tokens.radius.sm, alignItems: 'center', justifyContent: 'center' },
  orLabel: { textAlign: 'center', marginTop: tokens.space.lg, marginBottom: tokens.space.sm },
  avatarOptionsRow: { flexDirection: 'row', justifyContent: 'center', gap: tokens.space.lg },
  avatarOption: {
    width: AVATAR_OPTION_SIZE,
    height: AVATAR_OPTION_SIZE,
    borderRadius: tokens.radius.pill,
    backgroundColor: tokens.color.surfaceSunken,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: tokens.color.border,
  },
  avatarOptionSelected: { borderColor: tokens.color.success, backgroundColor: tokens.color.successSoft },
  avatarOptionEmoji: { fontSize: Math.round(AVATAR_OPTION_SIZE * 0.48) },
  removePhotoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: tokens.space.xs, minHeight: tokens.hit.min, marginTop: tokens.space.md },
  removePhotoText: { color: tokens.color.red },
  modalCancelBtn: {
    marginTop: tokens.space.md,
    minHeight: tokens.hit.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderTopColor: tokens.color.divider,
  },
  modalCancelText: { color: tokens.color.inkMuted },
});
