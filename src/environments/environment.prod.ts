export const environment: {
	apiUrl: string;
	production: boolean;
	companyId: string;
	defaultLanguage: string;
	languages: AppLanguage[];
	firebase: FirebaseWebConfig;
} = {
	apiUrl: '',
	production: true,
	companyId: 'openunity',
	defaultLanguage: 'en',
	// Web app "OpenUnity" inside the shared Firebase project vroom-8ef42 (together with VRoom and
	// Assetra). These values are public by design: access is controlled by the Firestore rules.
	firebase: {
		apiKey: 'AIzaSyDDvvPlZfa7RSmpZUaqHTHqu7LK9yXgQxc',
		authDomain: 'vroom-8ef42.firebaseapp.com',
		projectId: 'vroom-8ef42',
		storageBucket: 'vroom-8ef42.firebasestorage.app',
		messagingSenderId: '398914265119',
		appId: '1:398914265119:web:23b566c0c8e1e3be18752a',
	},
	languages: [
		{
			code: 'uk',
			name: 'Ukrainian',
			nativeName: 'Українська',
			flagSrc: 'flags/ukraine.svg',
			htmlLang: 'uk',
			population: 35,
		},
		{
			code: 'en',
			name: 'English',
			nativeName: 'English',
			flagSrc: 'flags/united-kingdom.svg',
			htmlLang: 'en',
			population: 280,
		},
	],
};

export interface FirebaseWebConfig {
	apiKey: string;
	authDomain: string;
	projectId: string;
	storageBucket: string;
	messagingSenderId: string;
	appId: string;
}

export interface AppLanguage {
	code: string;
	name: string;
	nativeName: string;
	flagSrc: string;
	htmlLang: string;
	population: number;
}
